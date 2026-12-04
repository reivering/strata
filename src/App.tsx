import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  INITIAL_BLUEPRINTS,
  INITIAL_CANVAS_BOARDS,
  INITIAL_CANVAS_EDGES,
  INITIAL_CANVAS_MESSAGES,
  INITIAL_CANVAS_NODES,
  INITIAL_CONNECTORS,
  INITIAL_CONTEXT_DOCS,
  INITIAL_DRIVE_FILES,
  INITIAL_FEEDBACK,
  INITIAL_PROJECTS,
  INITIAL_TASKS,
  INITIAL_THEMES,
  INITIAL_THREADS,
  MEMBERS,
  RUNNERS,
} from './data/mockData';
import {
  AgentModelId,
  AgentThread,
  BlueprintDoc,
  CanvasBoard,
  CanvasEdge,
  CanvasNode,
  CanvasNodeKind,
  CanvasRoomMessage,
  CloudMirrorConfig,
  ConnectorItem,
  ContextDoc,
  DriveFileItem,
  FeedbackItem,
  GeneratedFileFormat,
  MemberId,
  ModuleId,
  Project,
  ProjectId,
  TaskItem,
  TaskStatus,
} from './types/strata';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { CommandPalette } from './components/CommandPalette';
import { ConnectorsModal } from './components/ConnectorsModal';
import { ImportProjectModal } from './components/ImportProjectModal';
import { OnboardingModal, ProviderAuthState } from './components/OnboardingModal';
import { CanvasView } from './components/modules/CanvasView';
import { AgentChatPane, AgentsView } from './components/modules/AgentsView';
import { ContextView } from './components/modules/ContextView';
import { BlueprintsView } from './components/modules/BlueprintsView';
import { TasksView } from './components/modules/TasksView';
import { FilesView } from './components/modules/FilesView';
import { FeedbackView } from './components/modules/FeedbackView';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [projects, setProjects] = useState<Project[]>(INITIAL_PROJECTS);
  const [projectId, setProjectId] = useState<ProjectId>('new-project');
  const [activeModule, setActiveModule] = useState<ModuleId>('canvas');
  const [selectedItemId, setSelectedItemId] = useState<string | undefined>(undefined);
  const [currentUserId, setCurrentUserId] = useState<MemberId>('jaime');
  const [commandOpen, setCommandOpen] = useState(false);
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(true);
  const [showGuideStrip, setShowGuideStrip] = useState(true);
  const [authState, setAuthState] = useState<ProviderAuthState>({
    claude: true,
    codex: true,
    gemini: false,
    github: true,
    drive: false,
  });
  const [agentDrawerOpen, setAgentDrawerOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [canvasBoards, setCanvasBoards] = useState<CanvasBoard[]>(INITIAL_CANVAS_BOARDS);
  const [activeBoardId, setActiveBoardId] = useState<string>('brd-onb-main');
  const [canvasNodes, setCanvasNodes] = useState<CanvasNode[]>(INITIAL_CANVAS_NODES);
  const [canvasEdges, setCanvasEdges] = useState<CanvasEdge[]>(INITIAL_CANVAS_EDGES);
  const [canvasMessages, setCanvasMessages] = useState<CanvasRoomMessage[]>(INITIAL_CANVAS_MESSAGES);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>(INITIAL_DRIVE_FILES);
  const [connectors, setConnectors] = useState<ConnectorItem[]>(INITIAL_CONNECTORS);
  const [threads, setThreads] = useState<AgentThread[]>(INITIAL_THREADS);
  const [activeThreadId, setActiveThreadId] = useState<string>('th-onb');
  const [contextDocs, setContextDocs] = useState<ContextDoc[]>(INITIAL_CONTEXT_DOCS);
  const [blueprints, setBlueprints] = useState<BlueprintDoc[]>(INITIAL_BLUEPRINTS);
  const [tasks, setTasks] = useState<TaskItem[]>(INITIAL_TASKS);
  const [feedback, setFeedback] = useState<FeedbackItem[]>(INITIAL_FEEDBACK);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 2800);
  };

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setConnectorsOpen(false);
        setImportOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeProject = projects.find((p) => p.id === projectId) || projects[0];
  const currentUser = MEMBERS[currentUserId];

  const projBoards = useMemo(
    () => canvasBoards.filter((b) => b.projectId === projectId),
    [canvasBoards, projectId]
  );
  const activeBoard = useMemo(
    () => projBoards.find((b) => b.id === activeBoardId) || projBoards[0],
    [projBoards, activeBoardId]
  );

  const projNodes = useMemo(
    () => canvasNodes.filter((n) => n.projectId === projectId && n.boardId === activeBoard?.id),
    [canvasNodes, projectId, activeBoard?.id]
  );
  const projEdges = useMemo(
    () => canvasEdges.filter((e) => e.projectId === projectId && e.boardId === activeBoard?.id),
    [canvasEdges, projectId, activeBoard?.id]
  );
  const projRoomMessages = useMemo(
    () => canvasMessages.filter((m) => m.projectId === projectId && m.boardId === activeBoard?.id),
    [canvasMessages, projectId, activeBoard?.id]
  );
  const projFiles = useMemo(() => driveFiles.filter((f) => f.projectId === projectId), [driveFiles, projectId]);
  const projThreads = useMemo(() => threads.filter((t) => t.projectId === projectId), [threads, projectId]);
  const projContextDocs = useMemo(
    () => contextDocs.filter((r) => r.projectId === projectId),
    [contextDocs, projectId]
  );
  const projBps = useMemo(() => blueprints.filter((b) => b.projectId === projectId), [blueprints, projectId]);
  const projTasks = useMemo(() => tasks.filter((w) => w.projectId === projectId), [tasks, projectId]);
  const projFeedback = useMemo(() => feedback.filter((f) => f.projectId === projectId), [feedback, projectId]);
  const projThemes = useMemo(() => INITIAL_THEMES.filter((t) => t.projectId === projectId), [projectId]);

  const activeDrawerThread = useMemo(
    () => projThreads.find((t) => t.id === activeThreadId) || projThreads[0],
    [projThreads, activeThreadId]
  );

  const counts = useMemo(
    () => ({
      canvasNodes: projNodes.length,
      threadsWaiting: projThreads.filter((t) => t.status === 'waiting-input').length,
      pendingSuggestions: projContextDocs.reduce(
        (sum, r) => sum + r.suggestions.filter((s) => s.status === 'pending').length,
        0
      ),
      openTasks: projTasks.filter((w) => w.status !== 'Done').length,
      filesCount: projFiles.filter((f) => f.kind !== 'folder').length,
      unprocessedFeedback: projFeedback.filter((f) => f.status === 'To process').length,
      connectedCount: connectors.filter((c) => c.status === 'connected').length,
    }),
    [projNodes, projThreads, projContextDocs, projTasks, projFiles, projFeedback, connectors]
  );

  const navigate = (mod: ModuleId, itemId?: string) => {
    setActiveModule(mod);
    setSelectedItemId(itemId);
  };

  const selectProject = (id: ProjectId) => {
    setProjectId(id);
    setSelectedItemId(undefined);
    const firstBoard = canvasBoards.find((b) => b.projectId === id);
    if (firstBoard) setActiveBoardId(firstBoard.id);
    if (id === 'new-project') {
      setActiveModule('canvas');
      setActiveThreadId('th-onb');
    } else {
      setActiveThreadId('th-1');
    }
  };

  const startOnboardingDemo = () => {
    setProjectId('new-project');
    setActiveBoardId('brd-onb-main');
    setActiveModule('canvas');
    setSelectedItemId(undefined);
    setActiveThreadId('th-onb');
  };

  // Canvas handlers
  const handleMoveNode = (nodeId: string, x: number, y: number) => {
    setCanvasNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, x, y } : n)));
  };

  const findOpenCanvasSpot = (existing: CanvasNode[]) => {
    const candidates = [
      { x: 48, y: 376 },
      { x: 696, y: 72 },
      { x: 696, y: 386 },
      { x: 48, y: 80 },
      { x: 364, y: 72 },
    ];
    for (const pos of candidates) {
      const collides = existing.some((n) => Math.abs(n.x - pos.x) < 230 && Math.abs(n.y - pos.y) < 190);
      if (!collides) return pos;
    }
    return { x: 48 + (existing.length % 3) * 320, y: 90 + Math.floor(existing.length / 3) * 260 };
  };

  const handleCreateFeatureBoard = (name: string) => {
    const id = `brd-${Date.now()}`;
    setCanvasBoards((prev) => [...prev, { id, projectId, name, scope: 'feature' }]);
    setActiveBoardId(id);
    showNotice(`Created feature canvas "${name}"`);
  };

  const handleAddNode = (title: string, note: string, kind: CanvasNodeKind = 'note') => {
    const count = projNodes.length;
    const newId = `node-${Date.now()}`;
    const milestone = activeProject.milestones[Math.min(count % 3, activeProject.milestones.length - 1)];
    const spot = findOpenCanvasSpot(projNodes);
    setCanvasNodes((prev) => [
      ...prev,
      {
        id: newId,
        projectId,
        boardId: activeBoard.id,
        title,
        note,
        kind,
        authorId: currentUserId,
        x: spot.x,
        y: spot.y,
        votes: 1,
        milestone,
        comments: [],
      },
    ]);
  };

  const handleVoteNode = (nodeId: string) => {
    setCanvasNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, votes: n.votes + 1 } : n)));
  };

  const handleCommentNode = (nodeId: string, text: string) => {
    setCanvasNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              comments: [
                ...n.comments,
                { id: `cm-${Date.now()}`, authorId: currentUserId, authorName: currentUser.name, text },
              ],
            }
          : n
      )
    );
  };

  const handleConnectNodes = (fromId: string, toId: string) => {
    setCanvasEdges((prev) => {
      if (prev.some((e) => e.boardId === activeBoard.id && e.from === fromId && e.to === toId)) return prev;
      return [...prev, { id: `ed-${Date.now()}`, projectId, boardId: activeBoard.id, from: fromId, to: toId }];
    });
  };

  const handleGenerateCanvasCard = (
    prompt: string,
    kind: CanvasNodeKind,
    modelId: AgentModelId,
    fileFormat: GeneratedFileFormat = 'pdf'
  ) => {
    const cleanTitle = prompt.length > 42 ? `${prompt.slice(0, 42).trim()}...` : prompt;
    const newId = `gen-${Date.now()}`;
    const anchor = projNodes[projNodes.length - 1];
    const runner = RUNNERS[modelId];
    const milestone = activeProject.milestones[Math.min(1, activeProject.milestones.length - 1)];
    const spot = findOpenCanvasSpot(projNodes);
    const slug = prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 26);

    setCanvasNodes((prev) => [
      ...prev,
      {
        id: newId,
        projectId,
        boardId: activeBoard.id,
        title: cleanTitle,
        note: `Drafted by ${runner.name}: "${prompt}"`,
        kind,
        wireframeVariant: kind === 'wireframe' ? 'custom' : undefined,
        fileMeta:
          kind === 'file'
            ? {
                filename: `${slug || 'draft'}.${fileFormat}`,
                format: fileFormat,
                sizeLabel: fileFormat === 'pdf' ? '142 KB' : '12 KB',
                excerpt: `Generated by ${runner.name} from prompt: "${prompt}". Ready to save into Files.`,
              }
            : undefined,
        authorId: 'agent',
        generatedByModel: modelId,
        x: spot.x,
        y: spot.y,
        votes: 1,
        milestone,
        comments: [],
      },
    ]);

    if (anchor) {
      setCanvasEdges((prev) => [
        ...prev,
        { id: `ed-${Date.now()}`, projectId, boardId: activeBoard.id, from: anchor.id, to: newId },
      ]);
    }

    setCanvasMessages((prev) => [
      ...prev,
      {
        id: `crm-u-${Date.now()}`,
        projectId,
        boardId: activeBoard.id,
        senderName: currentUser.name,
        senderType: 'human',
        timestamp: 'Just now',
        text: prompt,
      },
      {
        id: `crm-a-${Date.now() + 1}`,
        projectId,
        boardId: activeBoard.id,
        senderName: runner.name,
        senderType: 'agent',
        modelId,
        timestamp: 'Just now',
        text:
          kind === 'file'
            ? `Generated ${slug || 'draft'}.${fileFormat} and placed it on the canvas. Click Save to Files to mirror it to cloud storage.`
            : `Generated a ${kind} card for "${cleanTitle}" and linked it onto the canvas.`,
        createdNodeId: newId,
      },
    ]);

    showNotice(`${runner.name} added a ${kind === 'file' ? fileFormat.toUpperCase() : kind} card`);
  };

  const handleSaveCardToFiles = (node: CanvasNode) => {
    if (!node.fileMeta) return;
    const synced = activeProject.cloudMirror.provider !== 'none';
    setDriveFiles((prev) => [
      {
        id: `fl-${Date.now()}`,
        projectId,
        parentId: null,
        name: node.fileMeta!.filename,
        kind: node.fileMeta!.format,
        sizeLabel: node.fileMeta!.sizeLabel,
        updatedAt: 'Just now',
        updatedBy: RUNNERS[node.generatedByModel || 'claude-opus']?.name || currentUser.name,
        syncState: synced ? 'synced' : 'local',
        previewText: `${node.title}\n\n${node.fileMeta!.excerpt}`,
      },
      ...prev,
    ]);
    setCanvasNodes((prev) =>
      prev.map((n) =>
        n.id === node.id && n.fileMeta ? { ...n, fileMeta: { ...n.fileMeta, savedToFiles: true } } : n
      )
    );
    showNotice(synced ? `Saved ${node.fileMeta.filename} and synced to cloud folder` : `Saved ${node.fileMeta.filename} to Files`);
  };

  const handleSendRoomMessage = (text: string, askModel?: AgentModelId, generateKind?: CanvasNodeKind) => {
    if (askModel && generateKind) {
      handleGenerateCanvasCard(text.replace(/^@ai\s*/i, ''), generateKind, askModel);
      return;
    }

    setCanvasMessages((prev) => [
      ...prev,
      {
        id: `crm-${Date.now()}`,
        projectId,
        boardId: activeBoard.id,
        senderName: currentUser.name,
        senderType: 'human',
        timestamp: 'Just now',
        text,
      },
    ]);
  };

  const handleClearCanvas = () => {
    setCanvasNodes((prev) => prev.filter((n) => n.boardId !== activeBoard.id));
    setCanvasEdges((prev) => prev.filter((e) => e.boardId !== activeBoard.id));
  };

  const handleRestoreSampleCanvas = () => {
    const sampleNodes = INITIAL_CANVAS_NODES.filter((n) => n.boardId === activeBoard.id);
    const sampleEdges = INITIAL_CANVAS_EDGES.filter((e) => e.boardId === activeBoard.id);
    setCanvasNodes((prev) => [...prev.filter((n) => n.boardId !== activeBoard.id), ...sampleNodes]);
    setCanvasEdges((prev) => [...prev.filter((e) => e.boardId !== activeBoard.id), ...sampleEdges]);
  };

  const handleFinalizeToMilestones = (
    newName: string,
    briefSummary: string,
    clarifications: { question: string; answer: string }[],
    isFeatureExpansion: boolean
  ) => {
    if (isFeatureExpansion) {
      const ctxId = `CTX-${Math.floor(20 + Math.random() * 70)}`;
      setContextDocs((prev) => [
        ...prev,
        {
          id: ctxId,
          projectId,
          section: 'Feature Context',
          title: activeBoard.name,
          updatedAt: 'Just now',
          updatedBy: currentUser.name,
          summary: briefSummary,
          blocks: projNodes.map((n) => ({ heading: n.title, body: n.note })),
          suggestions: [],
          comments: [],
        },
      ]);

      const addedTasks: TaskItem[] = projNodes.map((n, idx) => ({
        id: `T-${Math.floor(60 + idx + Math.random() * 20)}`,
        projectId,
        title: n.title,
        milestone: n.milestone,
        status: 'Ready',
        assigneeId: n.authorId === 'agent' ? currentUserId : n.authorId,
        dueDate: `2026-12-${String(12 + idx * 2).padStart(2, '0')}`,
        description: n.note,
        checklist: [{ id: `ck-${Date.now()}-${idx}`, text: `Integrate cleanly with ${activeProject.name} Blueprints`, done: false }],
        comments: [],
        linkedContextId: ctxId,
        startWeek: 4 + idx,
        durationWeeks: 2,
      }));
      setTasks((prev) => [...addedTasks, ...prev]);
      setActiveModule('tasks');
      showNotice(`Appended ${addedTasks.length} tasks for "${activeBoard.name}"`);
      return;
    }

    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, name: newName, isOnboarding: false } : p))
    );

    const forgedContext: ContextDoc[] = [
      {
        id: 'CTX-101',
        projectId,
        section: 'Product Overview',
        title: `${newName} Project Brief`,
        updatedAt: 'Just now',
        updatedBy: currentUser.name,
        summary: briefSummary,
        blocks: [
          ...clarifications.map((c) => ({ heading: c.question, body: c.answer })),
          ...projNodes.map((n) => ({ heading: n.title, body: n.note })),
        ],
        suggestions: [],
        comments: [],
      },
    ];

    const forgedBps: BlueprintDoc[] = [
      {
        id: 'BP-101',
        projectId,
        category: 'Containers',
        title: `${newName} System Architecture`,
        updatedAt: 'Just now',
        summary: 'Generated from your collaborative canvas and mapped in Floorplan.',
        files: ['app/src/Board.tsx', 'server/routes/items.ts', 'server/runner/dispatch.ts', 'server/db/store.ts'],
        body: 'Combines a reactive web workspace, local sync server, SQLite store and background agent dispatcher.',
        mermaidDiagram: {
          nodes: [
            { id: 'ui', label: 'Web Workspace', sub: 'app/src/Board.tsx', x: 36, y: 110 },
            { id: 'srv', label: 'Sync Server', sub: 'server/routes/items.ts', x: 335, y: 110 },
            { id: 'db', label: 'SQLite Store', sub: 'server/db/store.ts', x: 634, y: 110 },
          ],
          edges: [
            { from: 'ui', to: 'srv', label: 'Live updates' },
            { from: 'srv', to: 'db', label: 'Persist state' },
          ],
        },
        suggestions: [],
      },
    ];

    const forgedTasks: TaskItem[] = projNodes.map((n, idx) => ({
      id: `T-${101 + idx}`,
      projectId,
      title: n.title,
      milestone: n.milestone,
      status: idx === 0 ? 'In progress' : 'Ready',
      assigneeId: n.authorId === 'agent' ? currentUserId : n.authorId,
      dueDate: `2026-12-${String(10 + idx * 3).padStart(2, '0')}`,
      runnerId: idx === 0 ? 'codex' : undefined,
      description: n.note,
      checklist: [
        { id: `ck-f1-${idx}`, text: `Implement core behavior for "${n.title}"`, done: false },
        { id: `ck-f2-${idx}`, text: 'Verify against Blueprint and Context', done: false },
      ],
      comments: [],
      linkedContextId: 'CTX-101',
      linkedBlueprintId: 'BP-101',
      startWeek: idx + 1,
      durationWeeks: 2,
    }));

    setContextDocs((prev) => [...prev.filter((r) => r.projectId !== projectId), ...forgedContext]);
    setBlueprints((prev) => [...prev.filter((b) => b.projectId !== projectId), ...forgedBps]);
    setTasks((prev) => [...prev.filter((w) => w.projectId !== projectId), ...forgedTasks]);
    setActiveModule('tasks');
    showNotice(`Created ${forgedTasks.length} milestone tasks on the board`);
  };

  // Files & Cloud Mirror handlers
  const handleUploadFiles = (
    parentId: string | null,
    uploaded: { name: string; sizeLabel: string; kind: DriveFileItem['kind']; previewText?: string }[]
  ) => {
    const synced = activeProject.cloudMirror.provider !== 'none';
    const created: DriveFileItem[] = uploaded.map((u, i) => ({
      id: `fl-${Date.now()}-${i}`,
      projectId,
      parentId,
      name: u.name,
      kind: u.kind,
      sizeLabel: u.sizeLabel,
      updatedAt: 'Just now',
      updatedBy: currentUser.name,
      syncState: synced ? 'synced' : 'local',
      previewText: u.previewText,
    }));
    setDriveFiles((prev) => [...created, ...prev]);
    if (synced) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId ? { ...p, cloudMirror: { ...p.cloudMirror, lastSynced: 'Just now' } } : p
        )
      );
    }
    showNotice(
      synced
        ? `Uploaded ${created.length} file${created.length > 1 ? 's' : ''} & mirrored to cloud`
        : `Uploaded ${created.length} file${created.length > 1 ? 's' : ''}`
    );
  };

  const handleCreateFolder = (parentId: string | null, name: string) => {
    const synced = activeProject.cloudMirror.provider !== 'none';
    setDriveFiles((prev) => [
      {
        id: `fld-${Date.now()}`,
        projectId,
        parentId,
        name,
        kind: 'folder',
        sizeLabel: '0 items',
        updatedAt: 'Just now',
        updatedBy: currentUser.name,
        syncState: synced ? 'synced' : 'local',
      },
      ...prev,
    ]);
  };

  const handleMoveFileToFolder = (fileId: string, folderId: string | null) => {
    setDriveFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, parentId: folderId } : f)));
    showNotice('Moved item');
  };

  const handleUpdateCloudMirror = (config: CloudMirrorConfig) => {
    setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, cloudMirror: config } : p)));
    setDriveFiles((prev) =>
      prev.map((f) => (f.projectId === projectId ? { ...f, syncState: 'synced' } : f))
    );
    showNotice(`Two-way mirror connected to ${config.folderName}`);
  };

  const handleSyncCloudNow = () => {
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId ? { ...p, cloudMirror: { ...p.cloudMirror, lastSynced: 'Just now' } } : p
      )
    );
    showNotice('Cloud folder synced two ways');
  };

  // Connectors & Import handlers
  const handleToggleConnector = (id: string) => {
    setConnectors((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, status: c.status === 'connected' ? 'available' : 'connected' } : c
      )
    );
  };

  const handleAddMcpUrl = (url: string) => {
    setConnectors((prev) => [
      ...prev,
      {
        id: `mcp-${Date.now()}`,
        name: url.replace(/^https?:\/\//, '').slice(0, 28),
        category: 'MCP',
        status: 'connected',
        detail: url,
      },
    ]);
    showNotice('Added custom MCP connector');
  };

  const handleCompleteImport = (repoUrl: string, migratedSummary: string) => {
    setProjectId('teenyverse');
    setActiveBoardId('brd-tv-core');
    setContextDocs((prev) => [
      {
        id: `CTX-MIG`,
        projectId: 'teenyverse',
        section: 'Product Overview',
        title: 'Migrated Chat & Repo Context',
        updatedAt: 'Just now',
        updatedBy: currentUser.name,
        summary: `Imported from ${repoUrl}`,
        blocks: [{ heading: 'Migrated Conversation Bundle', body: migratedSummary }],
        suggestions: [],
        comments: [],
      },
      ...prev.filter((d) => d.id !== 'CTX-MIG'),
    ]);
    setActiveModule('blueprints');
    showNotice('Imported repository Floorplan and migrated chat context');
  };

  // Agent Chat & Dispatch handlers
  const handleSendMessage = (
    threadId: string,
    text: string,
    runnerId: AgentModelId,
    dispatchTask: boolean
  ) => {
    const runner = RUNNERS[runnerId];
    let createdTaskId: string | undefined;

    if (dispatchTask) {
      createdTaskId = `T-${Math.floor(50 + Math.random() * 45)}`;
      const newTask: TaskItem = {
        id: createdTaskId,
        projectId,
        title: text.length > 56 ? `${text.slice(0, 56)}...` : text,
        milestone: activeProject.milestones[0],
        status: 'In progress',
        assigneeId: currentUserId,
        dueDate: '2026-12-12',
        runnerId,
        description: text,
        checklist: [{ id: `ck-${Date.now()}`, text: 'Implement and verify changes', done: false }],
        comments: [],
        branch: `agent/${createdTaskId.toLowerCase()}`,
        startWeek: 2,
        durationWeeks: 2,
      };
      setTasks((prev) => [newTask, ...prev]);
    }

    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        return {
          ...t,
          updatedAt: 'Just now',
          linkedTaskId: createdTaskId || t.linkedTaskId,
          messages: [
            ...t.messages,
            {
              id: `m-${Date.now()}`,
              role: 'human',
              senderName: currentUser.name,
              senderHandle: currentUser.handle,
              timestamp: 'Just now',
              text,
            },
            {
              id: `m-${Date.now() + 1}`,
              role: 'agent',
              senderName: runner.name,
              runnerId,
              timestamp: 'Just now',
              linkedTaskId: createdTaskId || t.linkedTaskId,
              text: createdTaskId
                ? `Created ${createdTaskId} on the board, checked out branch agent/${createdTaskId.toLowerCase()} and started working against your current Context and Blueprints.`
                : `Checked live Context, Files and Floorplan Blueprints for ${activeProject.name}. Ready to explain, edit, or dispatch a task.`,
            },
          ],
        };
      })
    );

    if (createdTaskId) {
      showNotice(`Dispatched ${runner.name} on ${createdTaskId}`);
    }
  };

  const handleChangeThreadRunner = (threadId: string, runnerId: AgentModelId) => {
    const runner = RUNNERS[runnerId];
    const targetThread = threads.find((t) => t.id === threadId);

    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        return {
          ...t,
          runnerId,
          updatedAt: 'Just now',
          messages: [
            ...t.messages.map((m) =>
              m.quotaWarning ? { ...m, quotaWarning: { ...m.quotaWarning, handedOffTo: runnerId } } : m
            ),
            {
              id: `m-switch-${Date.now()}`,
              role: 'agent',
              senderName: runner.name,
              runnerId,
              timestamp: 'Just now',
              text: `Picked up this thread${targetThread?.branch ? ` and branch ${targetThread.branch}` : ''} with full context. Continuing remaining tests now.`,
            },
          ],
        };
      })
    );

    if (targetThread?.linkedTaskId) {
      setTasks((prev) =>
        prev.map((w) =>
          w.id === targetThread.linkedTaskId
            ? {
                ...w,
                runnerId,
                handoffNote: w.handoffNote ? { ...w.handoffNote, switchedTo: runnerId } : undefined,
              }
            : w
        )
      );
    }

    showNotice(`Switched thread runner to ${runner.name}`);
  };

  const handleAnswerQuestion = (threadId: string, messageId: string, optionId: string) => {
    let chosenSummary = '';
    let targetContextId: string | undefined;
    let unblockTaskId: string | undefined;

    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        return {
          ...t,
          status: 'active',
          updatedAt: 'Just now',
          messages: [
            ...t.messages.map((m) => {
              if (m.id !== messageId || !m.question) return m;
              const opt = m.question.options.find((o) => o.id === optionId);
              chosenSummary = opt?.summary || '';
              targetContextId = m.question.targetContextId;
              unblockTaskId = m.question.unblocksTaskId;
              return {
                ...m,
                question: {
                  ...m.question,
                  resolvedOptionId: optionId,
                  resolvedBy: currentUser.name,
                },
              };
            }),
            {
              id: `m-ans-${Date.now()}`,
              role: 'agent',
              senderName: RUNNERS[t.runnerId]?.name || 'Agent',
              runnerId: t.runnerId,
              timestamp: 'Just now',
              text: 'Got it. Queued a tracked suggestion in Context and resumed the task.',
            },
          ],
        };
      })
    );

    if (targetContextId && chosenSummary) {
      setContextDocs((prev) =>
        prev.map((r) =>
          r.id === targetContextId
            ? {
                ...r,
                suggestions: [
                  {
                    id: `sug-${Date.now()}`,
                    author: currentUser.name,
                    createdAt: 'Just now',
                    beforeText: '',
                    afterText: chosenSummary,
                    reason: 'Confirmed in Agents thread.',
                    status: 'pending',
                  },
                  ...r.suggestions,
                ],
              }
            : r
        )
      );
    }

    if (unblockTaskId) {
      setTasks((prev) =>
        prev.map((w) =>
          w.id === unblockTaskId ? { ...w, status: 'In progress', blockedQuestion: undefined } : w
        )
      );
    }

    showNotice('Confirmed choice and updated Context');
  };

  const handleCreateThread = () => {
    const newId = `th-${Date.now()}`;
    setThreads((prev) => [
      {
        id: newId,
        projectId,
        title: 'New conversation',
        runnerId: 'codex',
        status: 'active',
        updatedAt: 'Just now',
        messages: [
          {
            id: `m-${Date.now()}`,
            role: 'agent',
            senderName: 'Codex',
            runnerId: 'codex',
            timestamp: 'Just now',
            text: `Connected to ${activeProject.name} Context, Blueprints, Files and Tasks. What should we build next?`,
          },
        ],
      },
      ...prev,
    ]);
    setActiveThreadId(newId);
  };

  const handleAskInDrawer = (question: string) => {
    const existing = projThreads[0];
    if (existing) {
      setActiveThreadId(existing.id);
      handleSendMessage(existing.id, question, existing.runnerId, false);
    }
    setAgentDrawerOpen(true);
  };

  // Context doc handlers
  const handleResolveSuggestion = (docId: string, sugId: string, action: 'accepted' | 'rejected') => {
    setContextDocs((prev) =>
      prev.map((r) => {
        if (r.id !== docId) return r;
        const target = r.suggestions.find((s) => s.id === sugId);
        return {
          ...r,
          blocks:
            action === 'accepted' && target
              ? [...r.blocks, { heading: 'Confirmed update', body: target.afterText }]
              : r.blocks,
          suggestions: r.suggestions.map((s) => (s.id === sugId ? { ...s, status: action } : s)),
        };
      })
    );
  };

  const handleAddComment = (docId: string, body: string) => {
    setContextDocs((prev) =>
      prev.map((r) =>
        r.id === docId
          ? {
              ...r,
              comments: [
                ...r.comments,
                { id: `c-${Date.now()}`, author: currentUser.name, timestamp: 'Just now', body, resolved: false },
              ],
            }
          : r
      )
    );
  };

  // Tasks handlers
  const handleUpdateTaskStatus = (taskId: string, status: TaskStatus) => {
    setTasks((prev) => prev.map((w) => (w.id === taskId ? { ...w, status } : w)));
  };

  const handleUpdateTaskMeta = (taskId: string, patch: { assigneeId?: MemberId; dueDate?: string }) => {
    setTasks((prev) => prev.map((w) => (w.id === taskId ? { ...w, ...patch } : w)));
  };

  const handleToggleChecklistItem = (taskId: string, itemId: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId
          ? {
              ...w,
              checklist: w.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)),
            }
          : w
      )
    );
  };

  const handleAddChecklistItem = (taskId: string, text: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId
          ? { ...w, checklist: [...w.checklist, { id: `ck-${Date.now()}`, text, done: false }] }
          : w
      )
    );
  };

  const handleAddTaskComment = (taskId: string, body: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId
          ? {
              ...w,
              comments: [
                ...w.comments,
                { id: `tc-${Date.now()}`, authorId: currentUserId, timestamp: 'Just now', body },
              ],
            }
          : w
      )
    );
  };

  const handleCreateTask = (title: string, milestone: string, assigneeId: MemberId, dueDate?: string) => {
    const id = `T-${Math.floor(50 + Math.random() * 45)}`;
    setTasks((prev) => [
      {
        id,
        projectId,
        title,
        milestone,
        status: 'Ready',
        assigneeId,
        dueDate,
        description: 'Created on the Tasks board.',
        checklist: [],
        comments: [],
        startWeek: 3,
        durationWeeks: 2,
      },
      ...prev,
    ]);
  };

  const handleDispatchTaskInChat = (task: TaskItem, runnerId: AgentModelId) => {
    const existing = threads.find((t) => t.linkedTaskId === task.id);
    if (existing) {
      setActiveThreadId(existing.id);
      setActiveModule('agents');
      return;
    }

    const newThreadId = `th-${Date.now()}`;
    const runner = RUNNERS[runnerId];
    setTasks((prev) =>
      prev.map((w) => (w.id === task.id ? { ...w, runnerId, status: 'In progress' } : w))
    );
    setThreads((prev) => [
      {
        id: newThreadId,
        projectId,
        title: `${task.title} (${task.id})`,
        runnerId,
        linkedTaskId: task.id,
        branch: task.branch || `feat/${task.id.toLowerCase()}`,
        status: 'active',
        updatedAt: 'Just now',
        messages: [
          {
            id: `m-${Date.now()}`,
            role: 'agent',
            senderName: runner.name,
            runnerId,
            timestamp: 'Just now',
            linkedTaskId: task.id,
            text: `Started working on ${task.id}: "${task.title}". Reading linked Context and Blueprints now.`,
          },
        ],
      },
      ...prev,
    ]);
    setActiveThreadId(newThreadId);
    setActiveModule('agents');
  };

  const handleSwitchTaskRunner = (taskId: string, runnerId: AgentModelId) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId
          ? {
              ...w,
              runnerId,
              handoffNote: w.handoffNote ? { ...w.handoffNote, switchedTo: runnerId } : undefined,
            }
          : w
      )
    );
    const linked = threads.find((t) => t.linkedTaskId === taskId);
    if (linked) {
      handleChangeThreadRunner(linked.id, runnerId);
    } else {
      showNotice(`Switched runner to ${RUNNERS[runnerId].name}`);
    }
  };

  const handleApprovePr = (taskId: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId && w.pr && !w.pr.approvedBy.includes(currentUserId)
          ? { ...w, pr: { ...w.pr, approvedBy: [...w.pr.approvedBy, currentUserId] } }
          : w
      )
    );
  };

  const handleMergePr = (taskId: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId && w.pr ? { ...w, status: 'Done', pr: { ...w.pr, merged: true } } : w
      )
    );
    showNotice('Merged pull request and moved task to Done');
  };

  // Feedback handlers
  const handleUpdateFeedbackStatus = (id: string, status: FeedbackItem['status']) => {
    setFeedback((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)));
  };

  const handleCreateTaskFromFeedback = (item: FeedbackItem) => {
    const newId = `T-${Math.floor(55 + Math.random() * 40)}`;
    setTasks((prev) => [
      {
        id: newId,
        projectId,
        title: item.quote || item.content.slice(0, 52),
        milestone: activeProject.milestones[1] || activeProject.milestones[0],
        status: 'Ready',
        assigneeId: currentUserId,
        dueDate: '2026-12-15',
        description: item.content,
        checklist: [{ id: `ck-${Date.now()}`, text: `Resolve report ${item.id}`, done: false }],
        comments: [],
        startWeek: 4,
        durationWeeks: 2,
      },
      ...prev,
    ]);
    setFeedback((prev) =>
      prev.map((f) => (f.id === item.id ? { ...f, status: 'Processed', linkedTaskId: newId } : f))
    );
    showNotice(`Created ${newId} on the Tasks board`);
  };

  const handleAddFeedback = (reporter: string, content: string) => {
    setFeedback((prev) => [
      {
        id: `FB-${Math.floor(110 + Math.random() * 80)}`,
        projectId,
        reporter,
        createdAt: 'Just now',
        status: 'To process',
        content,
      },
      ...prev,
    ]);
  };

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-canvas text-primary">
      <Sidebar
        projects={projects}
        activeProject={activeProject}
        onSelectProject={selectProject}
        onStartOnboardingDemo={startOnboardingDemo}
        onOpenSetupGuide={() => setOnboardingOpen(true)}
        onOpenImportProject={() => setImportOpen(true)}
        onOpenConnectors={() => setConnectorsOpen(true)}
        activeModule={activeModule}
        onSelectModule={(mod) => {
          setActiveModule(mod);
          setSelectedItemId(undefined);
          if (mod === 'agents' || mod === 'canvas') setAgentDrawerOpen(false);
        }}
        counts={counts}
        members={MEMBERS}
        currentUser={currentUser}
        onSwitchUser={setCurrentUserId}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar
          project={activeProject}
          activeModule={activeModule}
          agentDrawerOpen={agentDrawerOpen}
          onToggleAgentDrawer={() => setAgentDrawerOpen((v) => !v)}
          onOpenCommand={() => setCommandOpen(true)}
          onStartOnboardingDemo={startOnboardingDemo}
          onOpenImportProject={() => setImportOpen(true)}
          onSwitchToOngoing={() => {
            selectProject('teenyverse');
            setActiveModule('tasks');
          }}
        />

        {/* Quiet step-by-step interactive guide strip */}
        {showGuideStrip && !onboardingOpen && (
          <div className="h-9 px-6 border-b border-hairline bg-surface/60 flex items-center justify-between gap-4 text-[12px] shrink-0">
            <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap">
              <span className="text-muted">Quick guide:</span>
              <button
                onClick={() => setActiveModule('canvas')}
                className={`cursor-pointer transition-colors ${
                  activeModule === 'canvas' ? 'text-primary font-medium' : 'text-secondary hover:text-primary'
                }`}
              >
                1. Shape ideas &amp; drafts on Canvas
              </button>
              <button
                onClick={() => setActiveModule('blueprints')}
                className={`cursor-pointer transition-colors ${
                  activeModule === 'blueprints' ? 'text-primary font-medium' : 'text-secondary hover:text-primary'
                }`}
              >
                2. Inspect architecture in Blueprints
              </button>
              <button
                onClick={() => setActiveModule('tasks')}
                className={`cursor-pointer transition-colors ${
                  activeModule === 'tasks' ? 'text-primary font-medium' : 'text-secondary hover:text-primary'
                }`}
              >
                3. Dispatch agents on Tasks board
              </button>
              <button
                onClick={() => setActiveModule('agents')}
                className={`cursor-pointer transition-colors ${
                  activeModule === 'agents' ? 'text-primary font-medium' : 'text-secondary hover:text-primary'
                }`}
              >
                4. Chat &amp; switch models in Agents
              </button>
            </div>
            <button
              onClick={() => setShowGuideStrip(false)}
              className="text-muted hover:text-primary shrink-0 cursor-pointer"
              title="Dismiss guide"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        )}

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 min-w-0 overflow-hidden">
            {activeModule === 'canvas' && activeBoard && (
              <CanvasView
                project={activeProject}
                boards={projBoards}
                activeBoard={activeBoard}
                onSelectBoard={setActiveBoardId}
                onCreateFeatureBoard={handleCreateFeatureBoard}
                nodes={projNodes}
                edges={projEdges}
                roomMessages={projRoomMessages}
                members={MEMBERS}
                runners={RUNNERS}
                currentUser={currentUser}
                onMoveNode={handleMoveNode}
                onAddNode={handleAddNode}
                onVoteNode={handleVoteNode}
                onCommentNode={handleCommentNode}
                onConnectNodes={handleConnectNodes}
                onGenerateCanvasCard={handleGenerateCanvasCard}
                onSaveCardToFiles={handleSaveCardToFiles}
                onSendRoomMessage={handleSendRoomMessage}
                onClearCanvas={handleClearCanvas}
                onRestoreSampleCanvas={handleRestoreSampleCanvas}
                onFinalizeToMilestones={handleFinalizeToMilestones}
              />
            )}

            {activeModule === 'agents' && (
              <AgentsView
                threads={projThreads}
                activeThreadId={activeDrawerThread?.id || ''}
                onSelectThread={setActiveThreadId}
                onCreateThread={handleCreateThread}
                runners={RUNNERS}
                currentUser={currentUser}
                onSendMessage={handleSendMessage}
                onChangeThreadRunner={handleChangeThreadRunner}
                onAnswerQuestion={handleAnswerQuestion}
                onNavigate={navigate}
              />
            )}

            {activeModule === 'context' && (
              <ContextView
                docs={projContextDocs}
                selectedId={selectedItemId}
                onResolveSuggestion={handleResolveSuggestion}
                onAddComment={handleAddComment}
              />
            )}

            {activeModule === 'blueprints' && (
              <BlueprintsView
                project={activeProject}
                blueprints={projBps}
                selectedId={selectedItemId}
                theme={theme}
                onAskAboutBlueprint={handleAskInDrawer}
              />
            )}

            {activeModule === 'tasks' && (
              <TasksView
                project={activeProject}
                tasks={projTasks}
                members={MEMBERS}
                runners={RUNNERS}
                currentUser={currentUser}
                selectedId={selectedItemId}
                onUpdateStatus={handleUpdateTaskStatus}
                onUpdateTaskMeta={handleUpdateTaskMeta}
                onToggleChecklistItem={handleToggleChecklistItem}
                onAddChecklistItem={handleAddChecklistItem}
                onAddTaskComment={handleAddTaskComment}
                onCreateTask={handleCreateTask}
                onDispatchInChat={handleDispatchTaskInChat}
                onSwitchRunner={handleSwitchTaskRunner}
                onApprovePr={handleApprovePr}
                onMergePr={handleMergePr}
                onNavigate={navigate}
              />
            )}

            {activeModule === 'files' && (
              <FilesView
                project={activeProject}
                files={projFiles}
                onUploadFiles={handleUploadFiles}
                onCreateFolder={handleCreateFolder}
                onMoveFileToFolder={handleMoveFileToFolder}
                onUpdateCloudMirror={handleUpdateCloudMirror}
                onSyncNow={handleSyncCloudNow}
                onAskAboutFile={(file) =>
                  handleAskInDrawer(`Read "${file.name}" from Files and summarize how it impacts our current Tasks.`)
                }
              />
            )}

            {activeModule === 'feedback' && (
              <FeedbackView
                feedback={projFeedback}
                themes={projThemes}
                onUpdateStatus={handleUpdateFeedbackStatus}
                onCreateTaskFromFeedback={handleCreateTaskFromFeedback}
                onAddFeedback={handleAddFeedback}
                onNavigate={navigate}
              />
            )}
          </main>

          {/* Persistent in-app Agent Chat Drawer */}
          {agentDrawerOpen && activeModule !== 'agents' && activeModule !== 'canvas' && activeDrawerThread && (
            <aside className="w-[400px] shrink-0 border-l border-hairline flex flex-col bg-canvas">
              <div className="h-10 px-4 border-b border-hairline flex items-center justify-between bg-surface/40">
                <span className="text-[12px] text-muted">Project agent</span>
                <button
                  onClick={() => setAgentDrawerOpen(false)}
                  className="text-muted hover:text-primary cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
              <div className="flex-1 min-h-0 flex">
                <AgentChatPane
                  thread={activeDrawerThread}
                  runners={RUNNERS}
                  currentUser={currentUser}
                  compact
                  onSendMessage={handleSendMessage}
                  onChangeThreadRunner={handleChangeThreadRunner}
                  onAnswerQuestion={handleAnswerQuestion}
                  onNavigate={navigate}
                />
              </div>
            </aside>
          )}
        </div>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        tasks={projTasks}
        contextDocs={projContextDocs}
        blueprints={projBps}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onStartOnboarding={startOnboardingDemo}
        onNavigate={navigate}
      />

      <ConnectorsModal
        open={connectorsOpen}
        onClose={() => setConnectorsOpen(false)}
        connectors={connectors}
        onToggleConnector={handleToggleConnector}
        onAddMcpUrl={handleAddMcpUrl}
      />

      <ImportProjectModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onCompleteImport={handleCompleteImport}
      />

      <OnboardingModal
        open={onboardingOpen}
        authState={authState}
        onToggleProvider={(key) =>
          setAuthState((prev) => ({ ...prev, [key]: !prev[key] }))
        }
        onFinishPath={(path, enableGuide) => {
          setOnboardingOpen(false);
          setShowGuideStrip(enableGuide);
          if (path === 'canvas') {
            startOnboardingDemo();
          } else if (path === 'import') {
            setImportOpen(true);
          } else {
            selectProject('teenyverse');
            setActiveModule('tasks');
          }
        }}
        onClose={() => setOnboardingOpen(false)}
      />

      {notice && (
        <div className="fixed bottom-5 left-[260px] z-50 px-3.5 py-2 rounded-[8px] bg-elevated border border-strong text-[12.5px] text-primary">
          {notice}
        </div>
      )}
    </div>
  );
}
