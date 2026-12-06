import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import { projectContext } from '../server/projectContext';

type App = Awaited<ReturnType<typeof makeApp>>;

async function patch(t: App, url: string, body: unknown) {
  const res = await t.app.request(url, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

describe('Humans dev chat channels & project context', () => {
  it('creates topic channels, routes @mentions to Inbox, summons AI, dispatches actions, and feeds projectContext', async () => {
    const t = await makeApp();
    await t.ctx.store.setSetting('accessMode', 'team');
    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;

    // 1. Create a topic channel
    const created = await t.post(`/api/projects/${projectId}/channels`, {
      name: 'auth-flow',
      topic: 'Decide OAuth token rotation and session expiry',
    });
    expect(created.status).toBe(200);
    const channelId = created.data.channel.id as string;
    expect(created.data.channel.name).toBe('auth-flow');

    // 2. Post message tagging @nuha -> creates Inbox mention for nuha
    const m1 = await t.post(`/api/channels/${channelId}/messages`, {
      text: 'Hey @nuha should we rotate refresh tokens every 7 days?',
      author: { name: 'Anan', memberId: 'anan', handle: '@anan' },
    });
    expect(m1.status).toBe(200);
    await t.settle();

    const ws1 = (await t.get('/api/workspace')).data;
    const mention = ws1.inbox.find(
      (i: { kind: string; recipientId: string; channelId?: string }) =>
        i.kind === 'mention' && i.recipientId === 'nuha' && i.channelId === channelId
    );
    expect(mention).toBeTruthy();

    // 3. Inline reply from Inbox posts back into the Humans channel and resolves the Inbox item
    const replyRes = await t.post(`/api/inbox/${mention.id}/reply`, {
      text: 'Yes, 7-day rotation with sliding reuse detection.',
      author: { name: 'Nuha', memberId: 'nuha' },
    });
    expect(replyRes.status).toBe(200);
    const ws2 = (await t.get('/api/workspace')).data;
    const chAfterReply = ws2.channels.find((c: { id: string }) => c.id === channelId);
    expect(chAfterReply.messages.some((m: { text: string; senderId?: string }) => m.text.includes('7-day rotation') && m.senderId === 'nuha')).toBe(true);
    expect(ws2.inbox.find((i: { id: string }) => i.id === mention.id)?.doneAt).toBeTruthy();

    // 4. Summon @claude in the Humans channel -> AI joins the group conversation
    const m2 = await t.post(`/api/channels/${channelId}/messages`, {
      text: '@claude give us a quick trade-off check on sliding reuse detection.',
      author: { name: 'Anan', memberId: 'anan', handle: '@anan' },
    });
    expect(m2.status).toBe(200);
    await t.settle();
    const ws3 = (await t.get('/api/workspace')).data;
    const chAfterAi = ws3.channels.find((c: { id: string }) => c.id === channelId);
    expect(chAfterAi.messages.some((m: { role: string }) => m.role === 'agent')).toBe(true);

    // 5. Verify projectContext includes team roster and Humans channel discussion
    const promptCtx = await projectContext(t.ctx.store, projectId);
    expect(promptCtx).toContain('## Team members');
    expect(promptCtx).toContain('@nuha');
    expect(promptCtx).toContain('Team discussions (Humans)');
    expect(promptCtx).toContain('#auth-flow');
    expect(promptCtx).toContain('7-day rotation');

    // 6. One-click "Send AI to build" from Humans channel creates task + linked thread
    const actTask = await t.post(`/api/channels/${channelId}/act`, {
      action: 'task',
      instruction: 'Implement 7-day refresh token rotation with sliding reuse detection',
      runnerId: 'claude-opus',
      author: { name: 'Anan', memberId: 'anan' },
    });
    expect(actTask.status).toBe(200);
    expect(actTask.data.taskId).toMatch(/^T-\d+$/);
    expect(actTask.data.threadId).toBeTruthy();
    await t.settle();

    // 7. One-click "Update Context" creates a Context suggestion
    const actCtx = await t.post(`/api/channels/${channelId}/act`, {
      action: 'context',
      instruction: 'Refresh tokens rotate every 7 days with sliding reuse detection.',
      author: { name: 'Anan', memberId: 'anan' },
    });
    expect(actCtx.status).toBe(200);
    expect(actCtx.data.contextId).toBeTruthy();
    const ws4 = (await t.get('/api/workspace')).data;
    const doc = ws4.contextDocs.find((d: { id: string }) => d.id === actCtx.data.contextId);
    expect(doc.suggestions.length).toBeGreaterThan(0);
  });
});

describe('Owner AI Delegate boundaries, briefing & override', () => {
  it('uses chosen delegate runner + reasoning, logs briefing metadata, and supports Override', async () => {
    const t = await makeApp();
    await t.ctx.store.setSetting('accessMode', 'team');

    // Configure owner (anan) delegate prefs: delegate to codex at high reasoning, auto-approve naming/ui-polish, handle teammate questions
    const prefRes = await t.put('/api/inbox/prefs', {
      autoAnswer: {
        enabled: true,
        delegateRunnerId: 'codex',
        delegateReasoning: 'high',
        autoApprove: ['naming', 'ui-polish'],
        escalate: ['schema', 'auth-security'],
        handleTeammateQuestions: true,
        rules: 'Use concise UI copy.',
      },
    });
    expect(prefRes.status).toBe(200);
    expect(prefRes.data.prefs.autoAnswer.delegateRunnerId).toBe('codex');
    expect(prefRes.data.prefs.autoAnswer.delegateReasoning).toBe('high');

    const capturedRuns: Array<{ runnerId: string; reasoning?: string; prompt: string }> = [];
    let askedOnce = false;
    t.ctx.runners.run = (async (req: { runnerId: string; reasoning?: string; prompt: string }) => {
      capturedRuns.push({ runnerId: req.runnerId, reasoning: req.reasoning, prompt: req.prompt });
      // Delegate evaluator prompt asks for JSON decision
      if (/Reply with JSON only/.test(req.prompt)) {
        return {
          text: JSON.stringify({
            optionId: 'opt-1',
            matchedRule: 'naming',
            rationale: 'Matches naming & copy auto-approve boundary.',
          }),
          backend: 'local',
        };
      }
      if (!askedOnce) {
        askedOnce = true;
        return {
          text:
            'Quick copy question.\n```strata-question\n' +
            JSON.stringify({
              prompt: 'Should button label say Save or Save changes?',
              options: [
                { label: 'Short', summary: 'Use Save' },
                { label: 'Long', summary: 'Use Save changes' },
              ],
            }) +
            '\n```',
          backend: 'local',
        };
      }
      return { text: 'Updated button label as requested.', backend: 'local' };
    }) as never;

    const ws0 = (await t.get('/api/workspace')).data;
    const project = ws0.projects[0];
    await t.put('/api/collections/tasks/T-910', {
      id: 'T-910',
      projectId: project.id,
      title: 'Polish save button copy',
      milestone: project.milestones[0],
      status: 'Ready',
      assigneeId: 'jaime',
      reviewerId: 'anan',
      description: 'Button wording polish',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    });

    const d = await t.post('/api/tasks/T-910/dispatch', { runnerId: 'claude-opus', author: { name: 'Jaime', memberId: 'jaime' } });
    expect(d.status).toBe(200);
    await t.settle();

    // Verify delegate runner & reasoning were passed to the evaluator call
    const delegateCall = capturedRuns.find((r) => /Reply with JSON only/.test(r.prompt));
    expect(delegateCall).toBeTruthy();
    expect(delegateCall?.runnerId).toBe('codex');
    expect(delegateCall?.reasoning).toBe('high');

    // Verify Inbox item is logged in AI Briefing with aiMeta
    const ws1 = (await t.get('/api/workspace')).data;
    const briefingItem = ws1.inbox.find((i: { taskId?: string; aiAnswer?: boolean }) => i.taskId === 'T-910' && i.aiAnswer);
    expect(briefingItem).toBeTruthy();
    expect(briefingItem.aiMeta?.matchedRule).toBe('naming');
    expect(briefingItem.aiMeta?.delegateModel).toBeTruthy();

    // Override the AI's ruling from the AI Briefing tab
    const ov = await t.post(`/api/inbox/${briefingItem.id}/override`, {
      text: 'Actually use Save changes for clarity.',
      author: { name: 'Anan', memberId: 'anan' },
    });
    expect(ov.status).toBe(200);
    await t.settle();

    const ws2 = (await t.get('/api/workspace')).data;
    const updatedItem = ws2.inbox.find((i: { id: string }) => i.id === briefingItem.id);
    expect(updatedItem.aiMeta?.overridden).toBe(true);
    expect(updatedItem.aiMeta?.overrideText).toContain('Save changes');
  });

  it('auto-answers teammate @owner questions in Humans chat when handleTeammateQuestions is enabled', async () => {
    const t = await makeApp();
    await t.ctx.store.setSetting('accessMode', 'team');
    await t.put('/api/inbox/prefs', {
      autoAnswer: {
        enabled: true,
        delegateRunnerId: 'claude-opus',
        delegateReasoning: 'medium',
        autoApprove: ['naming'],
        escalate: ['schema'],
        handleTeammateQuestions: true,
        rules: '',
      },
    });
    t.ctx.runners.run = (async (req: { prompt: string }) => {
      if (/Reply with JSON only/.test(req.prompt)) {
        return {
          text: JSON.stringify({
            text: 'Use title case for navigation labels.',
            matchedRule: 'naming',
            rationale: 'Covered by naming boundary.',
          }),
          backend: 'local',
        };
      }
      return { text: 'OK', backend: 'local' };
    }) as never;

    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;
    const ch = (await t.post(`/api/projects/${projectId}/channels`, { name: 'ui-copy', topic: 'Copy rules' })).data.channel;
    await t.post(`/api/channels/${ch.id}/messages`, {
      text: '@anan should nav labels be title case or sentence case?',
      author: { name: 'Nuha', memberId: 'nuha', handle: '@nuha' },
    });
    await t.settle();

    const ws1 = (await t.get('/api/workspace')).data;
    const updatedCh = ws1.channels.find((c: { id: string }) => c.id === ch.id);
    expect(updatedCh.messages.some((m: { role: string; text: string }) => m.role === 'agent' && m.text.includes('title case'))).toBe(true);
    const briefing = ws1.inbox.find((i: { channelId?: string; aiAnswer?: boolean }) => i.channelId === ch.id && i.aiAnswer);
    expect(briefing).toBeTruthy();
    expect(briefing.aiMeta?.matchedRule).toBe('naming');
  });
});

describe('Launch fixes: reasoning, task approve, rename, real member filtering, clean import', () => {
  it('persists model reasoning level and exposes it on runners', async () => {
    const t = await makeApp();
    const res = await t.put('/api/models', { runnerId: 'claude-opus', reasoning: 'max' });
    expect(res.status).toBe(200);
    const ws = (await t.get('/api/workspace')).data;
    const claude = ws.runners.find((r: { id: string }) => r.id === 'claude-opus');
    expect(claude.reasoning).toBe('max');
  });

  it('approves an In review task to Done and clears review inbox items', async () => {
    const t = await makeApp();
    const ws0 = (await t.get('/api/workspace')).data;
    const project = ws0.projects[0];
    await t.put('/api/collections/tasks/T-920', {
      id: 'T-920',
      projectId: project.id,
      title: 'Ship dark mode',
      milestone: project.milestones[0],
      status: 'In review',
      assigneeId: 'anan',
      description: 'Dark theme polish',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    });
    const res = await t.post('/api/tasks/T-920/review', { action: 'approve', memberId: 'anan' });
    expect(res.status).toBe(200);
    const ws1 = (await t.get('/api/workspace')).data;
    expect(ws1.tasks.find((x: { id: string }) => x.id === 'T-920')?.status).toBe('Done');
  });

  it('renames a project and sets leadMemberId via PATCH /api/projects/:id', async () => {
    const t = await makeApp();
    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;
    const res = await patch(t, `/api/projects/${projectId}`, { name: 'Renamed Launch App', leadMemberId: 'nuha' });
    expect(res.status).toBe(200);
    expect(res.data.project.name).toBe('Renamed Launch App');
    expect(res.data.project.leadMemberId).toBe('nuha');
  });

  it('filters out hardcoded sample teammates once real users exist', async () => {
    const t = await makeApp();
    const claimRes = await t.app.request('/api/access/claim', {
      method: 'POST',
      headers: { host: 'localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Founder', email: 'founder@example.com', password: 'correct horse' }),
    });
    expect(claimRes.status).toBe(200);
    const cookie = claimRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    const wsRes = await t.app.request('/api/workspace', {
      method: 'GET',
      headers: { host: 'localhost:5173', cookie },
    });
    expect(wsRes.status).toBe(200);
    const ws = await wsRes.json();
    const names = ws.members.map((m: { name: string }) => m.name);
    expect(names).toContain('Founder');
    expect(names).not.toContain('Jaime');
    expect(names).not.toContain('Nuha');
    expect(names).not.toContain('Anan');
  });

  it('imports a local repo without leaving a floorplan/ dir behind and converts open_questions to Inbox items', async () => {
    const t = await makeApp();
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-clean-repo-'));
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'README.md'), '# Clean Repo\n\nA tiny repo.\n');
    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const ok = true;\n');

    const bundle = JSON.stringify({
      project_name: 'Clean Repo',
      summary: 'A tiny repo.',
      open_questions: [{ question: 'Should we expose a REST endpoint?', owner: 'anan' }],
      tasks: [{ title: 'Add health check', status: 'Ready' }],
    });

    const res = await t.post('/api/projects/import', { source: repo, bundle });
    expect(res.status).toBe(200);
    await t.settle();

    // User's local repo must NOT be dirtied with a generated floorplan/ folder
    expect(fs.existsSync(path.join(repo, 'floorplan'))).toBe(false);

    // Imported open question must appear in Inbox as a real actionable question
    const ws = (await t.get('/api/workspace')).data;
    const pid = res.data.project.id as string;
    expect(ws.inbox.some((i: { projectId: string; kind: string; title: string }) => i.projectId === pid && i.kind === 'question' && i.title.includes('REST endpoint'))).toBe(true);
    // Imported task must have a valid member assigneeId (not missing/undefined)
    const importedTask = ws.tasks.find((x: { projectId: string }) => x.projectId === pid);
    expect(importedTask?.assigneeId).toBeTruthy();

    fs.rmSync(repo, { recursive: true, force: true });
  });

  it('routes @codex and @gemini in Canvas Room chat to the exact tagged model and stores media attachments', async () => {
    const t = await makeApp();
    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;
    const boardId = ws0.boards.find((b: { projectId: string }) => b.projectId === projectId).id as string;

    const calledRunners: string[] = [];
    t.ctx.runners.run = (async (req: { runnerId: string }) => {
      calledRunners.push(req.runnerId);
      return { text: JSON.stringify({ reply: `Hello from ${req.runnerId}`, card: null }), backend: 'local' };
    }) as never;

    const r1 = await t.post(`/api/projects/${projectId}/canvas/room`, {
      boardId,
      text: '@codex check the latency budget',
      senderName: 'Founder',
      askAi: false,
      modelId: 'claude-opus',
    });
    expect(r1.status).toBe(200);
    await t.settle();
    expect(calledRunners).toContain('codex');
    expect(calledRunners).not.toContain('claude-opus');

    // Attachment-only message (empty text)
    const r2 = await t.post(`/api/projects/${projectId}/canvas/room`, {
      boardId,
      text: '',
      attachments: [{ id: 'fl-1', name: 'mockup.png', mimeType: 'image/png', sizeLabel: '24 KB', url: '/api/files/fl-1/content' }],
      senderName: 'Founder',
      askAi: false,
    });
    expect(r2.status).toBe(200);
    const ws1 = (await t.get('/api/workspace')).data;
    const attachMsg = ws1.roomMessages.find((m: { attachments?: { name: string }[] }) => m.attachments?.[0]?.name === 'mockup.png');
    expect(attachMsg).toBeTruthy();
  });

  it('cancels in-flight Canvas runs, lets deleted suggested cards be re-added, supports @ai/@teammate card comments, and forwards accountId', async () => {
    const t = await makeApp();
    await t.ctx.store.setSetting('accessMode', 'team');
    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;
    const boardId = ws0.boards.find((b: { projectId: string }) => b.projectId === projectId).id as string;

    // 1. Cancel an in-flight Room chat run
    let sawAbort = false;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    t.ctx.runners.run = (async (req: { signal?: AbortSignal }) => {
      req.signal?.addEventListener('abort', () => {
        sawAbort = true;
        release();
      });
      await gate;
      return { text: JSON.stringify({ reply: 'Should not land', card: null }), backend: 'local' };
    }) as never;

    const rAsk = await t.post(`/api/projects/${projectId}/canvas/room`, {
      boardId,
      text: '@claude long thinking query',
      senderName: 'Anan',
      askAi: true,
    });
    expect(rAsk.status).toBe(200);
    const wsThinking = (await t.get('/api/workspace')).data;
    const thinking = wsThinking.roomMessages.find((m: { status?: string }) => m.status === 'thinking');
    expect(thinking).toBeTruthy();

    const rCancel = await t.post('/api/canvas/cancel', { messageId: thinking.id });
    expect(rCancel.status).toBe(200);
    await t.settle();
    expect(sawAbort).toBe(true);
    const wsCancelled = (await t.get('/api/workspace')).data;
    const stopped = wsCancelled.roomMessages.find((m: { id: string }) => m.id === thinking.id);
    expect(stopped?.text).toBe('Stopped.');

    // 2. Suggested card can be added, deleted, and added AGAIN!
    let capturedAccountId: string | undefined;
    t.ctx.runners.run = (async (req: { accountId?: string; runnerId: string }) => {
      capturedAccountId = req.accountId;
      return {
        text: JSON.stringify({
          reply: 'Great party game concept.',
          card: { kind: 'note', title: 'Trivia Bluff Mode', note: 'Four players bluff answers on phones.' },
        }),
        backend: 'local',
      };
    }) as never;

    await t.post(`/api/projects/${projectId}/canvas/room`, {
      boardId,
      text: '@claude suggest a game card',
      senderName: 'Anan',
      askAi: true,
      accountId: 'acct-anans-claude',
    });
    await t.settle();
    expect(capturedAccountId).toBe('acct-anans-claude');

    const wsSug = (await t.get('/api/workspace')).data;
    const sugMsg = wsSug.roomMessages.find((m: { suggestedCard?: { title: string } }) => m.suggestedCard?.title === 'Trivia Bluff Mode');
    expect(sugMsg).toBeTruthy();

    const add1 = await t.post(`/api/canvas/room/${sugMsg.id}/add-card`, {});
    expect(add1.status).toBe(200);
    const firstNodeId = add1.data.node.id as string;

    // Delete the card, then re-add it from the same Room chat message!
    await t.del(`/api/collections/nodes/${firstNodeId}`);
    const add2 = await t.post(`/api/canvas/room/${sugMsg.id}/add-card`, {});
    expect(add2.status).toBe(200);
    expect(add2.data.node.id).not.toBe(firstNodeId);
    const secondNodeId = add2.data.node.id as string;

    // 3. Card comment tagging @nuha and @codex notifies @nuha AND adds Codex AI reply on the card
    let cardCommentRunner = '';
    t.ctx.runners.run = (async (req: { runnerId: string }) => {
      cardCommentRunner = req.runnerId;
      return { text: 'Codex suggests adding a 15-second round timer.', backend: 'local' };
    }) as never;

    const cmRes = await t.post(`/api/canvas/nodes/${secondNodeId}/comments`, {
      text: 'Hey @nuha and @codex what timer length works best?',
      author: { name: 'Anan', memberId: 'anan' },
    });
    expect(cmRes.status).toBe(200);
    await t.settle();
    expect(cardCommentRunner).toBe('codex');

    const wsAfterCm = (await t.get('/api/workspace')).data;
    const updatedNode = wsAfterCm.nodes.find((n: { id: string }) => n.id === secondNodeId);
    expect(updatedNode.comments.some((c: { text: string }) => c.text.includes('15-second round timer'))).toBe(true);
    expect(wsAfterCm.inbox.some((i: { kind: string; recipientId: string; title: string }) => i.kind === 'mention' && i.recipientId === 'nuha' && i.title.includes('Trivia Bluff Mode'))).toBe(true);
  });

  it('executes universal strata-action blocks from card comments, Room chat, and Agents (regenerate visual, save to Files, create card, update task)', async () => {
    const t = await makeApp();
    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;
    const boardId = ws0.boards.find((b: { projectId: string }) => b.projectId === projectId).id as string;
    const existingTask = ws0.tasks.find((x: { projectId: string }) => x.projectId === projectId);
    const existingThread = ws0.threads.find((th: { projectId: string }) => th.projectId === projectId);

    // 1. Create a visual card on Canvas
    const gen = await t.post(`/api/projects/${projectId}/canvas/generate`, {
      boardId,
      prompt: 'Cover art for Sabah kart racing',
      kind: 'visual',
      modelId: 'codex',
      authorName: 'Nana',
    });
    expect(gen.status).toBe(200);
    await t.settle();
    const cardId = gen.data.node.id as string;
    const beforeAsset = (await t.get('/api/workspace')).data.nodes.find((n: { id: string }) => n.id === cardId)?.assetUrl;

    // 2. Comment on that card asking AI to redesign it -> AI emits update_card with regeneratePrompt -> actually regenerates the visual!
    let callCount = 0;
    t.ctx.runners.run = (async () => {
      callCount++;
      if (callCount === 1) {
        return {
          text:
            'Redrew the poster in a vibrant Jetpack Joyride style.\n```strata-action\n' +
            JSON.stringify({ action: 'update_card', nodeId: cardId, regeneratePrompt: 'Vibrant colourful Jetpack Joyride Sabah kart racing poster' }) +
            '\n```',
          backend: 'local',
        };
      }
      return { text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#ff3366"/></svg>', backend: 'local' };
    }) as never;

    const cm = await t.post(`/api/canvas/nodes/${cardId}/comments`, {
      text: '@ai make it colourful like Jetpack Joyride',
      modelId: 'codex',
      author: { name: 'Nana', memberId: 'anan' },
    });
    expect(cm.status).toBe(200);
    await t.settle();

    const wsAfterRegen = (await t.get('/api/workspace')).data;
    const regenCard = wsAfterRegen.nodes.find((n: { id: string }) => n.id === cardId);
    expect(regenCard.assetUrl).toBeTruthy();
    expect(regenCard.assetUrl).not.toBe(beforeAsset);
    expect(regenCard.comments.some((c: { text: string }) => c.text.includes('Regenerated visual'))).toBe(true);

    // 3. In Canvas Room chat, tell AI to save that card to Files AND update a Task's status!
    t.ctx.runners.run = (async () => ({
      text:
        'Saved the cover art and updated the task.\n```strata-action\n' +
        JSON.stringify([
          { action: 'save_card_to_files', nodeId: cardId, filename: 'sabah-kart-cover.svg' },
          { action: 'update_task', taskId: existingTask.id, status: 'Done' },
        ]) +
        '\n```',
      backend: 'local',
    })) as never;

    const roomAct = await t.post(`/api/projects/${projectId}/canvas/room`, {
      boardId,
      text: `@codex save the cover image to files and mark ${existingTask.id} done`,
      senderName: 'Nana',
      askAi: true,
      modelId: 'codex',
    });
    expect(roomAct.status).toBe(200);
    await t.settle();

    const wsAfterRoom = (await t.get('/api/workspace')).data;
    expect(wsAfterRoom.files.some((f: { projectId: string; name: string }) => f.projectId === projectId && f.name === 'sabah-kart-cover.svg')).toBe(true);
    expect(wsAfterRoom.tasks.find((x: { id: string }) => x.id === existingTask.id)?.status).toBe('Done');

    // 4. In Agents thread, tell AI to create a Canvas card!
    let agentStep = 0;
    t.ctx.runners.run = (async () => {
      agentStep++;
      if (agentStep === 1) {
        return {
          text:
            'Added the architecture note to your Canvas.\n```strata-action\n' +
            JSON.stringify({ action: 'create_card', kind: 'note', title: 'LAN Sync Architecture', prompt: 'WebSocket 60Hz tick loop on host laptop' }) +
            '\n```',
          backend: 'local',
        };
      }
      return { text: 'Host laptop runs authoritative 60Hz loop over home Wi-Fi.', backend: 'local' };
    }) as never;

    const agRes = await t.post(`/api/threads/${existingThread.id}/messages`, {
      text: 'Go make a Canvas card for our LAN Sync Architecture',
      author: { name: 'Nana', memberId: 'anan' },
    });
    expect(agRes.status).toBe(200);
    await t.settle();

    const wsAfterAgent = (await t.get('/api/workspace')).data;
    expect(wsAfterAgent.nodes.some((n: { projectId: string; title: string }) => n.projectId === projectId && n.title === 'LAN Sync Architecture')).toBe(true);
  });

  it('supports generate_media inline in Humans chat, arrange_canvas/move_card/link_cards, stripPendingActions, and cancel in Humans & Agents', async () => {
    const { stripPendingActions } = await import('../server/actions.js');
    expect(stripPendingActions('Making your art!\n```strata-action\n{"action":"generate_media"')).toBe('Making your art!');
    expect(stripPendingActions('Done!\n```strata-action\n{"action":"arrange_canvas"}\n```\nLooks neat.')).toBe('Done!\n\nLooks neat.');

    const t = await makeApp();
    const ws0 = (await t.get('/api/workspace')).data;
    const projectId = ws0.projects[0].id as string;
    const boardId = ws0.boards.find((b: { projectId: string }) => b.projectId === projectId).id as string;
    const chCreate = await t.post(`/api/projects/${projectId}/channels`, { name: 'general', topic: 'Team chat' });
    expect(chCreate.status).toBe(200);
    const channelId = chCreate.data.channel.id as string;
    const threadId = ws0.threads.find((th: { projectId: string }) => th.projectId === projectId).id as string;
    const initialNodeCount = ws0.nodes.filter((n: { projectId: string }) => n.projectId === projectId).length;

    // 1. Humans chat generate_media attaches generated visual inline WITHOUT creating an unwanted Canvas card
    let step = 0;
    t.ctx.runners.run = (async () => {
      step++;
      if (step === 1) {
        return {
          text:
            'Here is a kart concept image!\n```strata-action\n' +
            JSON.stringify({ action: 'generate_media', kind: 'visual', title: 'Kart Concept', filename: 'kart-concept.svg', prompt: 'Sabah kart racer concept' }) +
            '\n```',
          backend: 'local',
        };
      }
      return { text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#22c55e"/></svg>', backend: 'local' };
    }) as never;

    const humRes = await t.post(`/api/channels/${channelId}/messages`, {
      text: '@ai make a kart concept image here',
      author: { name: 'Nana', memberId: 'anan' },
      modelId: 'codex',
    });
    expect(humRes.status).toBe(200);
    await t.settle();

    const wsAfterHum = (await t.get('/api/workspace')).data;
    const chAfterHum = wsAfterHum.channels.find((c: { id: string }) => c.id === channelId);
    const humMsgs = chAfterHum.messages.filter((m: { role: string }) => m.role === 'agent');
    const latestHum = humMsgs[humMsgs.length - 1];
    expect(latestHum.attachments?.length).toBeGreaterThan(0);
    expect(latestHum.attachments[0].name).toBe('kart-concept.svg');
    expect(latestHum.text).not.toContain('strata-action');
    // Still same number of Canvas nodes (did NOT dump onto Canvas!)
    expect(wsAfterHum.nodes.filter((n: { projectId: string }) => n.projectId === projectId).length).toBe(initialNodeCount);

    // 2. Canvas arrange_canvas + move_card + link_cards
    const nodesInBoard = wsAfterHum.nodes.filter((n: { boardId: string }) => n.boardId === boardId);
    const firstNode = nodesInBoard[0];
    const secondNode = nodesInBoard[1];
    t.ctx.runners.run = (async () => ({
      text:
        'Tidied up your board!\n```strata-action\n' +
        JSON.stringify([
          { action: 'move_card', nodeId: firstNode.id, x: 420, y: 180 },
          ...(secondNode ? [{ action: 'link_cards', fromNodeId: firstNode.id, toNodeId: secondNode.id }] : []),
          { action: 'arrange_canvas', layout: 'hierarchy' },
        ]) +
        '\n```',
      backend: 'local',
    })) as never;

    await t.post(`/api/projects/${projectId}/canvas/room`, {
      boardId,
      text: '@ai tidy up the hierarchy of cards',
      senderName: 'Nana',
      askAi: true,
      modelId: 'codex',
    });
    await t.settle();
    const wsAfterArrange = (await t.get('/api/workspace')).data;
    const roomMsgs = wsAfterArrange.roomMessages.filter((m: { boardId: string }) => m.boardId === boardId);
    expect(roomMsgs[roomMsgs.length - 1].text).toContain('Arranged');

    // 3. Cancel active run in Humans chat AND Agents thread
    let humAborted = false;
    t.ctx.runners.run = ((req: { signal?: AbortSignal }) => new Promise((resolve) => {
      req.signal?.addEventListener('abort', () => { humAborted = true; resolve({ text: '', backend: 'local' }); });
    })) as never;

    await t.post(`/api/channels/${channelId}/messages`, {
      text: '@ai think forever',
      author: { name: 'Nana', memberId: 'anan' },
      modelId: 'codex',
    });
    await new Promise((r) => setTimeout(r, 40));
    const wsHumRunning = (await t.get('/api/workspace')).data;
    const chRunning = wsHumRunning.channels.find((c: { id: string }) => c.id === channelId);
    const runningHum = chRunning.messages.find((m: { streaming?: boolean }) => m.streaming === true);
    expect(runningHum).toBeTruthy();
    const cancelHum = await t.post('/api/channels/cancel', { channelId, messageId: runningHum.id });
    expect(cancelHum.status).toBe(200);
    await t.settle();
    expect(humAborted).toBe(true);

    let agAborted = false;
    t.ctx.runners.run = ((req: { signal?: AbortSignal }) => new Promise((resolve) => {
      req.signal?.addEventListener('abort', () => { agAborted = true; resolve({ text: '', backend: 'local' }); });
    })) as never;

    await t.post(`/api/threads/${threadId}/messages`, {
      text: 'Think forever in agents',
      author: { name: 'Nana', memberId: 'anan' },
    });
    await new Promise((r) => setTimeout(r, 40));
    const cancelAg = await t.post(`/api/threads/${threadId}/cancel`, {});
    expect(cancelAg.status).toBe(200);
    await t.settle();
    expect(agAborted).toBe(true);
  });
});
