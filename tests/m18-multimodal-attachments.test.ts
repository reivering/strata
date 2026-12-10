import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import { textToPdf } from '../server/canvas/pdf';
import {
  classifyAttachment,
  extractPdfText,
  prepareMultimodalPayload,
  resolveAttachments,
  type ResolvedAttachment,
} from '../server/files/attachments';
import {
  buildAnthropicContent,
  buildGeminiParts,
  buildOpenAiInput,
  Orchestrator,
  type RunRequest,
} from '../server/runners/orchestrator';
import { AuthService } from '../server/auth/oauth';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=',
  'base64'
);

describe('unified multimodal attachment pipeline', () => {
  it('classifies images, PDFs, SVGs/text/code, and unsupported binaries accurately', () => {
    expect(classifyAttachment('shot.png', 'image/png')).toBe('image');
    expect(classifyAttachment('photo.jpg', 'image/jpeg')).toBe('image');
    expect(classifyAttachment('Chapter5b_Prototyping.pdf', 'application/pdf')).toBe('pdf');
    // SVGs are XML text (never sent as raster image blocks)
    expect(classifyAttachment('diagram.svg', 'image/svg+xml')).toBe('text');
    expect(classifyAttachment('notes.md', 'text/markdown')).toBe('text');
    expect(classifyAttachment('data.csv', 'text/csv')).toBe('text');
    expect(classifyAttachment('archive.zip', 'application/zip')).toBe('binary');
  });

  it('resolves uploaded files from project storage, extracts PDF text for CLI fallback, and builds native payloads for Anthropic, OpenAI, and Gemini', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-mm-'));
    try {
      const pdfPath = path.join(tmp, 'Chapter5b_Prototyping.pdf');
      fs.writeFileSync(pdfPath, textToPdf('Chapter 5b Prototyping', 'Topic 1: Low-fidelity prototypes.\nTopic 2: Wizard of Oz testing.'));

      const pngPath = path.join(tmp, 'mockup.png');
      fs.writeFileSync(pngPath, TINY_PNG);

      const txtPath = path.join(tmp, 'spec.md');
      fs.writeFileSync(txtPath, '# Spec\nUse dark graphite theme.\n');

      const binPath = path.join(tmp, 'model.zip');
      fs.writeFileSync(binPath, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]));

      const atts: ResolvedAttachment[] = [
        { id: 'f1', name: 'Chapter5b_Prototyping.pdf', mimeType: 'application/pdf', category: 'pdf', absPath: pdfPath, sizeBytes: fs.statSync(pdfPath).size, sizeLabel: '2 KB' },
        { id: 'f2', name: 'mockup.png', mimeType: 'image/png', category: 'image', absPath: pngPath, sizeBytes: TINY_PNG.length, sizeLabel: '68 B' },
        { id: 'f3', name: 'spec.md', mimeType: 'text/markdown', category: 'text', absPath: txtPath, sizeBytes: fs.statSync(txtPath).size, sizeLabel: '32 B', textContent: '# Spec\nUse dark graphite theme.\n' },
        { id: 'f4', name: 'model.zip', mimeType: 'application/zip', category: 'binary', absPath: binPath, sizeBytes: 5, sizeLabel: '5 B' },
      ];

      // 1. Native PDF + Image backend (Anthropic API / Claude CLI / OpenAI API / Gemini API)
      const nativePrep = await prepareMultimodalPayload('Make study cards', atts, { nativeImages: true, nativePdfs: true });
      expect(nativePrep.nativeImages.map((a) => a.name)).toEqual(['mockup.png']);
      expect(nativePrep.nativePdfs.map((a) => a.name)).toEqual(['Chapter5b_Prototyping.pdf']);
      expect(nativePrep.promptText).toContain('Use dark graphite theme.');
      expect(nativePrep.promptText).toContain('binary content is not directly readable');

      const anthropicBlocks = buildAnthropicContent(nativePrep) as Array<Record<string, any>>;
      expect(anthropicBlocks.some((b) => b.type === 'image' && b.source?.media_type === 'image/png')).toBe(true);
      expect(anthropicBlocks.some((b) => b.type === 'document' && b.source?.media_type === 'application/pdf')).toBe(true);
      expect(anthropicBlocks.at(-1)?.type).toBe('text');

      const openAiInput = buildOpenAiInput(nativePrep) as Array<Record<string, any>>;
      const openAiContent = openAiInput[0].content as Array<Record<string, any>>;
      expect(openAiContent.some((b) => b.type === 'input_image' && String(b.image_url).startsWith('data:image/png;base64,'))).toBe(true);
      expect(openAiContent.some((b) => b.type === 'input_file' && b.filename === 'Chapter5b_Prototyping.pdf')).toBe(true);
      expect(openAiContent.at(-1)?.type).toBe('input_text');

      const geminiParts = buildGeminiParts(nativePrep);
      expect(geminiParts.some((p: any) => p.inlineData?.mimeType === 'image/png')).toBe(true);
      expect(geminiParts.some((p: any) => p.inlineData?.mimeType === 'application/pdf')).toBe(true);
      expect(geminiParts.at(-1)?.text).toContain('Make study cards');

      // 2. Codex CLI capabilities (imagePaths + extracted PDF text via unpdf)
      const codexPrep = await prepareMultimodalPayload('Make study cards', atts, { nativeImages: false, nativePdfs: false, imagePaths: true });
      expect(codexPrep.imagePaths).toEqual([pngPath]);
      expect(codexPrep.nativePdfs).toEqual([]);
      expect(codexPrep.promptText).toContain('[Page 1]');
      expect(codexPrep.promptText).toContain('Low-fidelity prototypes');
      expect(codexPrep.promptText).toContain('Wizard of Oz testing');

      // 3. Direct PDF text truncation notice
      const trunc = await extractPdfText(pdfPath, 25);
      expect(trunc.truncated).toBe(true);
      expect(trunc.text.length).toBe(25);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('sends native PDF + image blocks to Anthropic, OpenAI, and Gemini APIs and appends anti-XML rule in chat mode', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-mm-api-'));
    try {
      const pdfPath = path.join(tmp, 'slides.pdf');
      fs.writeFileSync(pdfPath, textToPdf('Slides', 'Key concept'));
      const att: ResolvedAttachment = {
        id: 'p1',
        name: 'slides.pdf',
        mimeType: 'application/pdf',
        category: 'pdf',
        absPath: pdfPath,
        sizeBytes: fs.statSync(pdfPath).size,
        sizeLabel: '1 KB',
      };

      const capturedBodies: Record<string, any> = {};
      const mockFetch: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (u.includes('anthropic.com')) {
          capturedBodies.anthropic = body;
          return new Response('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n\n', { status: 200 });
        }
        if (u.includes('openai.com')) {
          capturedBodies.openai = body;
          return new Response('data: {"type":"response.output_text.delta","delta":"ok"}\n\n', { status: 200 });
        }
        capturedBodies.gemini = body;
        return new Response('data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n', { status: 200 });
      }) as typeof fetch;

      const t = await makeApp({ seed: 'none' });
      const cfg = { ...t.ctx.config, runnerMode: 'auto' as const, env: { ANTHROPIC_API_KEY: 'sk-a', OPENAI_API_KEY: 'sk-o', GEMINI_API_KEY: 'sk-g' } };
      const auth = new AuthService(t.ctx.store, cfg, mockFetch, async () => ({ ok: false, version: '' }));
      const orch = new Orchestrator(auth, cfg, mockFetch);

      await orch.run({ runnerId: 'claude-opus', prompt: 'Summarize', system: 'Sys', mode: 'chat', attachments: [att] });
      await orch.run({ runnerId: 'codex', prompt: 'Summarize', system: 'Sys', mode: 'chat', attachments: [att] });
      await orch.run({ runnerId: 'gemini', prompt: 'Summarize', system: 'Sys', mode: 'chat', attachments: [att] });

      expect(capturedBodies.anthropic.system).toContain('Never emit <invoke>');
      expect(capturedBodies.anthropic.messages[0].content[0].type).toBe('document');
      expect(capturedBodies.openai.instructions).toContain('Never emit <invoke>');
      expect(capturedBodies.openai.input[0].content[0].type).toBe('input_file');
      expect(capturedBodies.gemini.systemInstruction.parts[0].text).toContain('Never emit <invoke>');
      expect(capturedBodies.gemini.contents[0].parts[0].inlineData.mimeType).toBe('application/pdf');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Canvas Room chat resolves uploaded PDF attachments and passes them natively to ctx.runners.run', async () => {
    const t = await makeApp({ seed: 'none' });
    const proj = (await t.post('/api/projects', { name: 'Study Notes' })).data.project;
    const board = (await t.ctx.store.all('boards')).find((b) => b.projectId === proj.id)!;

    // Upload a real PDF via the multipart files endpoint
    const pdfBytes = textToPdf('Chapter 5b Prototyping', 'Prototyping fidelity and iterative testing.');
    const form = new FormData();
    form.append('files', new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }), 'Chapter5b_Prototyping.pdf');
    const upRes = await t.app.request(`/api/projects/${proj.id}/files/upload`, { method: 'POST', body: form });
    expect(upRes.status).toBe(200);
    const uploaded = (await upRes.json()).files[0];

    // Verify resolveAttachments directly
    const resolved = await resolveAttachments(t.ctx, proj.id, [
      { id: uploaded.id, name: uploaded.name, mimeType: 'application/pdf', sizeLabel: uploaded.size },
    ]);
    expect(resolved.length).toBe(1);
    expect(resolved[0].category).toBe('pdf');
    expect(fs.existsSync(resolved[0].absPath)).toBe(true);

    // Intercept ctx.runners.run during Room chat
    const seenReqs: RunRequest[] = [];
    t.ctx.runners.run = (async (req: RunRequest) => {
      seenReqs.push(req);
      return {
        text: 'Created study cards from Chapter 5b.\n```strata-action\n{"action":"create_card","title":"Prototyping fidelity","note":"Low-fi vs high-fi prototypes"}\n```',
        backend: 'claude-cli',
      };
    }) as never;

    const roomRes = await t.post(`/api/projects/${proj.id}/canvas/room`, {
      boardId: board.id,
      text: '@ai make canvas cards for each major topic',
      senderName: 'Anan',
      askAi: true,
      modelId: 'claude-opus',
      attachments: [
        {
          id: uploaded.id,
          name: uploaded.name,
          mimeType: 'application/pdf',
          sizeLabel: String(uploaded.size ?? '1 KB'),
          url: `/api/files/${uploaded.id}/content`,
        },
      ],
    });
    expect(roomRes.status).toBe(200);
    await t.settle();

    expect(seenReqs.length).toBeGreaterThan(0);
    const roomReq = seenReqs[0];
    expect(roomReq.mode).toBe('chat');
    expect(roomReq.attachments?.length).toBe(1);
    expect(roomReq.attachments?.[0].name).toBe('Chapter5b_Prototyping.pdf');
    expect(roomReq.attachments?.[0].category).toBe('pdf');

    const nodes = (await t.ctx.store.all('nodes')).filter((n) => n.boardId === board.id);
    expect(nodes.some((n) => n.title === 'Prototyping fidelity')).toBe(true);

    // Also verify the Canvas center prompt bar (/canvas/generate) passes uploaded attachments natively!
    seenReqs.length = 0;
    const genRes = await t.post(`/api/projects/${proj.id}/canvas/generate`, {
      boardId: board.id,
      prompt: 'Summarize this PDF into a study card',
      kind: 'note',
      modelId: 'claude-opus',
      authorName: 'Anan',
      attachments: [
        {
          id: uploaded.id,
          name: uploaded.name,
          mimeType: 'application/pdf',
          sizeLabel: String(uploaded.size ?? '1 KB'),
          url: `/api/files/${uploaded.id}/content`,
        },
      ],
    });
    expect(genRes.status).toBe(200);
    await t.settle();
    expect(seenReqs.length).toBeGreaterThan(0);
    expect(seenReqs[0].mode).toBe('chat');
    expect(seenReqs[0].attachments?.length).toBe(1);
    expect(seenReqs[0].attachments?.[0].name).toBe('Chapter5b_Prototyping.pdf');
  });
});
