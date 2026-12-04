import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type {
  AgentModelId,
  CanvasBoard,
  CanvasNode,
  CanvasNodeKind,
  Change,
  ClarifyQuestion,
  FeedbackItem,
  FinalizeBrief,
  GeneratedFileFormat,
  MemberId,
  ModuleId,
  Project,
  ProjectId,
  ProviderKey,
  ProviderStatus,
  TaskItem,
  TaskStatus,
} from './types/strata';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { CommandPalette } from './components/CommandPalette';
import { ConnectorsModal } from './components/ConnectorsModal';
import { ImportProjectModal } from './components/ImportProjectModal';
import { OnboardingModal } from './components/OnboardingModal';
import { ShareModal } from './components/ShareModal';
import { accessApi, type AccessSession } from './lib/access';
import { NewProjectModal } from './components/NewProjectModal';
import { Tour, type TourStep } from './components/Tour';
import { CanvasView, type FinalizeApi } from './components/modules/CanvasView';
import { AgentChatPane, AgentsView } from './components/modules/AgentsView';
import { ContextView } from './components/modules/ContextView';
import { BlueprintsView } from './components/modules/BlueprintsView';
import { TasksView } from './components/modules/TasksView';
import { FilesView } from './components/modules/FilesView';
import { FeedbackView } from './components/modules/FeedbackView';
import { api, post } from './lib/api';
import { MEMBERS } from './lib/members';
import { useWorkspace } from './lib/useWorkspace';

const NATIVE_CONNECTORS: Record<string, ProviderKey> = {
  'conn-github': 'github',
  'conn-gdrive': 'google',
  'conn-sharepoint': 'microsoft',
};

type WithChanges = { changes?: Change[] };

export default function App({ session, refreshSession }: { session?: AccessSession; refreshSession?: () => Promise<void> } = {}) {
  const signedIn = session?.user ?? null;
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [projectId, setProjectId] = useState<ProjectId>('');
  const [activeModule, setActiveModule] = useState<ModuleId>('canvas');
  const [selectedItemId, setSelectedItemId] = useState<string | undefined>(undefined);
  const [currentUserId, setCurrentUserId] = useState<MemberId>(signedIn?.memberId ?? 'jaime');
  const [shareOpen, setShareOpen] = useState(false);
  // Signing in (or creating the owner account) makes that account the current member.
  useEffect(() => {
    if (signedIn) setCurrentUserId(signedIn.memberId);
  }, [signedIn?.memberId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [commandOpen, setCommandOpen] = useState(false);
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDriveUrl, setImportDriveUrl] = useState('');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [agentDrawerOpen, setAgentDrawerOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeBoardId, setActiveBoardId] = useState<string>('');
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [reportingKey, setReportingKey] = useState<string | undefined>(undefined);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const ws = useWorkspace(projectId, activeModule === 'canvas' ? activeBoardId : undefined, showNotice);
  const { cols, live, members, runners, setNodes: setCanvasNodes, setEdges: setCanvasEdges, setContextDocs, setTasks, setFeedback } = ws;
  const projects = cols.projects;
  const canvasBoards = cols.boards;
  const canvasNodes = cols.nodes;
  const canvasEdges = cols.edges;
  const canvasMessages = cols.roomMessages;
  const driveFiles = cols.files;
  const connectors = cols.connectors;
  const threads = cols.threads;
  const contextDocs = cols.contextDocs;
  const blueprints = cols.blueprints;
  const tasks = cols.tasks;
  const feedback = cols.feedback;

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

  // Provider status for onboarding and connectors.
  const refreshProviders = useCallback(async () => {
    try {
      const res = await api<{ providers: ProviderStatus[] }>('/api/auth/status');
      setProviders(res.providers);
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    if (ws.status === 'offline') {
      showNotice('Lost the connection to the Strata server. Start it with npm run dev.');
    }
    if (ws.status !== 'live') return;
    void refreshProviders();
    if (ws.onboardingComplete === false) setOnboardingOpen(true);
    // Returning from an OAuth redirect.
    const q = new URLSearchParams(window.location.search);
    const connected = q.get('connected');
    const authError = q.get('auth_error');
    if (connected || authError) {
      showNotice(connected ? `Connected ${connected}` : `Sign-in failed: ${authError}`);
      window.history.replaceState(null, '', window.location.pathname);
    }
    // Only react to the connection state changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws.status]);

  const activeProject = projects.find((p) => p.id === projectId) || projects[0];
  const currentUser =
    members[currentUserId] ??
    MEMBERS[currentUserId] ??
    (signedIn
      ? { id: signedIn.memberId, name: signedIn.name, handle: `@${signedIn.name.split(' ')[0]!.toLowerCase()}`, role: signedIn.role === 'owner' ? 'Owner' : 'Member', initials: signedIn.name.slice(0, 2).toUpperCase() }
      : Object.values(members)[0]);
  const author = { name: currentUser.name, handle: currentUser.handle, memberId: currentUser.id };

  useEffect(() => {
    if (!live || activeModule !== 'feedback' || !activeProject) return;
    setReportingKey(undefined);
    api<{ key: string }>(`/api/projects/${encodeURIComponent(activeProject.id)}/reporting-key`)
      .then((r) => setReportingKey(r.key))
      .catch(() => undefined);
  }, [live, activeModule, activeProject?.id]);

  const projBoards = useMemo(() => canvasBoards.filter((b) => b.projectId === projectId), [canvasBoards, projectId]);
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
  const projContextDocs = useMemo(() => contextDocs.filter((r) => r.projectId === projectId), [contextDocs, projectId]);
  const projBps = useMemo(() => blueprints.filter((b) => b.projectId === projectId), [blueprints, projectId]);
  const projTasks = useMemo(() => tasks.filter((w) => w.projectId === projectId), [tasks, projectId]);
  const projFeedback = useMemo(() => feedback.filter((f) => f.projectId === projectId), [feedback, projectId]);
  const projThemes = useMemo(() => cols.themes.filter((t) => t.projectId === projectId), [cols.themes, projectId]);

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

  /** Run a domain request, apply the changes it returns and surface errors as a notice. */
  const call = async <T extends WithChanges>(req: () => Promise<T>): Promise<T | undefined> => {
    if (!live) {
      showNotice('Start the Strata server with npm run dev to use this');
      return undefined;
    }
    try {
      const res = await req();
      ws.apply(res.changes);
      return res;
    } catch (e) {
      showNotice((e as Error).message);
      return undefined;
    }
  };

  const pid = encodeURIComponent(projectId);

  const navigate = (mod: ModuleId, itemId?: string) => {
    setActiveModule(mod);
    setSelectedItemId(itemId);
  };

  const selectProject = (id: ProjectId) => {
    setProjectId(id);
    setSelectedItemId(undefined);
    const firstBoard = canvasBoards.find((b) => b.projectId === id);
    if (firstBoard) setActiveBoardId(firstBoard.id);
    const firstThread = threads.find((t) => t.projectId === id);
    if (firstThread) setActiveThreadId(firstThread.id);
    if (projects.find((p) => p.id === id)?.isOnboarding) setActiveModule('canvas');
  };

  // Pick a project once the workspace loads, and again if the open one disappears.
  useEffect(() => {
    if (projects.length && !projects.some((p) => p.id === projectId)) selectProject(projects[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, projectId]);

  const startOnboardingDemo = () => setNewProjectOpen(true);

  const createProject = async (name: string): Promise<ProjectId | undefined> => {
    const res = await post<{ project: Project; board: CanvasBoard; thread: { id: string } } & WithChanges>('/api/projects', { name });
    ws.apply(res.changes);
    setProjectId(res.project.id);
    setActiveBoardId(res.board.id);
    setActiveThreadId(res.thread.id);
    setSelectedItemId(undefined);
    setActiveModule('canvas');
    return res.project.id;
  };

  const nextTaskId = () =>
    `T-${tasks.reduce((m, t) => Math.max(m, Number(t.id.match(/^T-(\d+)$/)?.[1] ?? 0)), 100) + 1}`;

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

  const handleCreateFeatureBoard = async (name: string) => {
    const res = await call(() => post<{ board: CanvasBoard } & WithChanges>(`/api/projects/${pid}/boards`, { name }));
    if (res) {
      setActiveBoardId(res.board.id);
      showNotice(`Created feature canvas "${name}"`);
    }
  };

  const handleAddNode = (title: string, note: string, kind: CanvasNodeKind = 'note') => {
    if (!activeBoard) return;
    const count = projNodes.length;
    const milestone = activeProject.milestones[Math.min(count % 3, activeProject.milestones.length - 1)];
    const spot = findOpenCanvasSpot(projNodes);
    setCanvasNodes((prev) => [
      ...prev,
      {
        id: `node-${Date.now()}`,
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
          ? { ...n, comments: [...n.comments, { id: `cm-${Date.now()}`, authorId: currentUserId, authorName: currentUser.name, text }] }
          : n
      )
    );
  };

  const handleConnectNodes = (fromId: string, toId: string) => {
    if (!activeBoard) return;
    setCanvasEdges((prev) => {
      if (prev.some((e) => e.boardId === activeBoard.id && e.from === fromId && e.to === toId)) return prev;
      return [...prev, { id: `ed-${Date.now()}`, projectId, boardId: activeBoard.id, from: fromId, to: toId }];
    });
  };

  const handleGenerateCanvasCard = async (
    prompt: string,
    kind: CanvasNodeKind,
    modelId: AgentModelId,
    fileFormat?: GeneratedFileFormat
  ) => {
    if (!activeBoard) return;
    const format = kind === 'file' ? fileFormat ?? 'pdf' : undefined;
    const res = await call(() =>
      post<WithChanges>(`/api/projects/${pid}/canvas/generate`, {
        boardId: activeBoard.id,
        prompt,
        kind,
        modelId,
        fileFormat: format,
        authorName: currentUser.name,
      })
    );
    if (res) showNotice(`${runners[modelId]?.name ?? 'Agent'} is drafting a ${format ? format.toUpperCase() : kind} card`);
  };

  const handleSaveCardToFiles = async (node: CanvasNode) => {
    if (!node.fileMeta || node.fileMeta.savedToFiles) return;
    const res = await call(() => post<WithChanges>(`/api/canvas/nodes/${encodeURIComponent(node.id)}/save-to-files`, {}));
    if (res) {
      const synced = activeProject.cloudMirror.provider !== 'none';
      showNotice(synced ? `Saved ${node.fileMeta.filename} and queued the cloud mirror` : `Saved ${node.fileMeta.filename} to Files`);
    }
  };

  const handleSendRoomMessage = async (text: string, askModel?: AgentModelId, generateKind?: CanvasNodeKind) => {
    if (!activeBoard) return;
    await call(() =>
      post<WithChanges>(`/api/projects/${pid}/canvas/room`, {
        boardId: activeBoard.id,
        text,
        senderName: currentUser.name,
        askModel,
        generateKind,
      })
    );
  };

  const handleClearCanvas = () => {
    if (!activeBoard) return;
    setCanvasNodes((prev) => prev.filter((n) => n.boardId !== activeBoard.id));
    setCanvasEdges((prev) => prev.filter((e) => e.boardId !== activeBoard.id));
  };

  const handleDeleteNode = (nodeId: string) => {
    setCanvasNodes((prev) => prev.filter((n) => n.id !== nodeId));
    setCanvasEdges((prev) => prev.filter((e) => e.from !== nodeId && e.to !== nodeId));
  };

  const requireLive = () => {
    if (!live) throw new Error('Start the Strata server with npm run dev to finalize with a model');
  };

  const finalizeApi: FinalizeApi = {
    clarify: async (modelId) => {
      requireLive();
      return post<{ questions: ClarifyQuestion[]; isFeatureExpansion: boolean }>(`/api/projects/${pid}/finalize/clarify`, {
        boardId: activeBoard?.id,
        modelId,
      });
    },
    brief: async (modelId, projectName, answers) => {
      requireLive();
      const res = await post<{ brief: FinalizeBrief }>(`/api/projects/${pid}/finalize/brief`, {
        boardId: activeBoard?.id,
        modelId,
        projectName,
        answers,
      });
      return res.brief;
    },
    forge: async (modelId, projectName, answers, brief) => {
      requireLive();
      const res = await post<{ createdTaskIds: string[] } & WithChanges>(`/api/projects/${pid}/finalize/forge`, {
        boardId: activeBoard?.id,
        modelId,
        projectName,
        answers,
        brief,
        author: currentUser.name,
        assigneeId: currentUserId,
      });
      ws.apply(res.changes);
      setActiveModule('tasks');
      showNotice(`Created ${res.createdTaskIds.length} milestone tasks. Floorplan is compiling the Blueprint.`);
    },
  };

  // Files and cloud mirror
  const handleUploadFiles = async (parentId: string | null, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    if (parentId) form.append('parentId', parentId);
    form.append('updatedBy', currentUser.name);
    const res = await call(() => api<WithChanges>(`/api/projects/${pid}/files/upload`, { method: 'POST', form }));
    if (res) {
      const synced = activeProject.cloudMirror.provider !== 'none';
      const n = files.length;
      showNotice(`Uploaded ${n} file${n > 1 ? 's' : ''}${synced ? ' and queued the cloud mirror' : ''}`);
    }
  };

  const handleCreateFolder = async (parentId: string | null, name: string) => {
    await call(() => post<WithChanges>(`/api/projects/${pid}/folders`, { name, parentId, updatedBy: currentUser.name }));
  };

  const handleMoveFileToFolder = async (fileId: string, folderId: string | null) => {
    const res = await call(() => post<WithChanges>(`/api/files/${encodeURIComponent(fileId)}/move`, { parentId: folderId }));
    if (res) showNotice('Moved item');
  };

  const linkMirror = async (targetProjectId: string, folderUrl: string) => {
    const res = await call(() =>
      post<{ project: Project; error?: string } & WithChanges>(`/api/projects/${encodeURIComponent(targetProjectId)}/mirror`, { folderUrl })
    );
    if (!res) return;
    ws.apply([{ collection: 'projects', op: 'upsert', item: res.project }]);
    showNotice(res.error ? res.error : `Two-way mirror linked to ${res.project.cloudMirror.folderName || 'the cloud folder'}`);
  };

  const handleSyncCloudNow = async () => {
    const res = await call(() =>
      post<{ pulled: number; pushed: number; deletedLocal: number; error?: string } & WithChanges>(`/api/projects/${pid}/mirror/sync`, {})
    );
    if (res) showNotice(res.error ? res.error : `Synced: ${res.pulled} pulled, ${res.pushed} pushed`);
  };

  // Providers, connectors and import
  const connectProvider = async (key: ProviderKey, secret?: string) => {
    if (!live) throw new Error('Start the Strata server with npm run dev to connect accounts');
    let list = providers;
    if (!list.length) {
      list = (await api<{ providers: ProviderStatus[] }>('/api/auth/status')).providers;
      setProviders(list);
    }
    const status = list.find((p) => p.key === key);
    if (secret) {
      setProviders((await post<{ providers: ProviderStatus[] }>(`/api/auth/${key}/key`, { apiKey: secret })).providers);
    } else if (status?.cliDetected) {
      setProviders((await post<{ providers: ProviderStatus[] }>(`/api/auth/${key}/cli`, {})).providers);
    } else if (status?.oauthConfigured) {
      window.location.href = `/api/auth/${key}/start`;
      return;
    } else {
      throw new Error(`No ${status?.name ?? key} CLI session or OAuth app found. Add a key in the setup guide instead.`);
    }
    await Promise.all([ws.refreshRunners(), ws.reload()]);
  };

  const disconnectProvider = async (key: ProviderKey) => {
    if (!live) return;
    setProviders((await post<{ providers: ProviderStatus[] }>(`/api/auth/${key}/disconnect`, {})).providers);
    await Promise.all([ws.refreshRunners(), ws.reload()]);
  };

  const addAiAccount = async (key: ProviderKey, method: 'cli' | 'api-key', apiKey?: string) => {
    setProviders((await post<{ providers: ProviderStatus[] }>(`/api/auth/${key}/accounts`, { method, apiKey })).providers);
    await ws.refreshRunners();
  };

  const removeAiAccount = async (id: string) => {
    setProviders((await api<{ providers: ProviderStatus[] }>(`/api/auth/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' })).providers);
    await ws.refreshRunners();
  };

  const handleToggleConnector = async (id: string) => {
    const row = connectors.find((c) => c.id === id);
    if (!row) return;
    if (!live) {
      showNotice('Start the Strata server with npm run dev to connect services');
      return;
    }
    const provider = NATIVE_CONNECTORS[id];
    try {
      if (provider) {
        if (row.status === 'connected') {
          await disconnectProvider(provider);
          showNotice(`Disconnected ${row.name}`);
        } else {
          await connectProvider(provider);
        }
      } else if (row.kind === 'mcp') {
        await call(() => post<WithChanges>(`/api/connectors/${encodeURIComponent(id)}/refresh`, {}));
      } else if (row.kind === 'composio') {
        showNotice('Set COMPOSIO_API_KEY in .env and restart Strata to enable the Composio bridge');
      }
    } catch (e) {
      showNotice((e as Error).message);
    }
  };

  const handleAddMcpUrl = async (url: string, token?: string) => {
    const res = await call(() =>
      post<{ connector: { name: string; status: string; detail: string } } & WithChanges>('/api/connectors/mcp', { url, token })
    );
    if (res) showNotice(res.connector.status === 'connected' ? `Added ${res.connector.name}` : res.connector.detail);
  };

  const handleRemoveConnector = async (id: string) => {
    await call(() => api<WithChanges>(`/api/connectors/${encodeURIComponent(id)}`, { method: 'DELETE' }));
  };

  const handleCompleteImport = async (input: { source: string; driveUrl: string; bundle: string }) => {
    if (!live) throw new Error('Start the Strata server with npm run dev to import a project');
    const res = await post<
      { project: Project; parsed: { decisions: number; openQuestions: number; activeTasks: number } } & WithChanges
    >('/api/projects/import', {
      source: input.source,
      driveUrl: input.driveUrl || undefined,
      bundle: input.bundle || undefined,
      author: currentUser.name,
    });
    ws.apply(res.changes);
    setProjectId(res.project.id);
    for (const c of res.changes ?? []) {
      if (c.op !== 'upsert') continue;
      if (c.collection === 'boards') setActiveBoardId(c.item.id);
      if (c.collection === 'threads') setActiveThreadId(c.item.id);
    }
    setActiveModule('blueprints');
    setSelectedItemId(undefined);
    const p = res.parsed;
    showNotice(
      `Imported ${res.project.name}. ${p.decisions} decisions, ${p.activeTasks} tasks and ${p.openQuestions} open questions migrated. Floorplan is scanning the codebase.`
    );
  };

  // Agents
  const handleSendMessage = async (threadId: string, text: string, runnerId: AgentModelId, dispatchTask: boolean) => {
    const res = await call(() =>
      post<{ taskId?: string } & WithChanges>(`/api/threads/${encodeURIComponent(threadId)}/messages`, {
        text,
        runnerId,
        dispatch: dispatchTask,
        author,
      })
    );
    if (res?.taskId) showNotice(`Dispatched ${runners[runnerId]?.name ?? 'agent'} on ${res.taskId}`);
  };

  const handleChangeThreadRunner = async (threadId: string, runnerId: AgentModelId) => {
    const res = await call(() => post<WithChanges>(`/api/threads/${encodeURIComponent(threadId)}/handoff`, { runnerId }));
    if (res) showNotice(`Handed the thread to ${runners[runnerId]?.name ?? runnerId}`);
  };

  const handleAnswerQuestion = async (threadId: string, messageId: string, optionId: string) => {
    const res = await call(() =>
      post<WithChanges>(`/api/threads/${encodeURIComponent(threadId)}/answer`, { messageId, optionId, author })
    );
    if (res) showNotice('Confirmed choice and queued a Context suggestion');
  };

  const handleCreateThread = async () => {
    const res = await call(() => post<{ thread: { id: string } } & WithChanges>('/api/threads', { projectId, runnerId: 'codex' }));
    if (res) setActiveThreadId(res.thread.id);
  };

  const handleAskInDrawer = async (question: string, focus?: string) => {
    const res = await call(() =>
      post<{ threadId: string } & WithChanges>(`/api/projects/${pid}/ask`, {
        question,
        focus,
        threadId: activeDrawerThread?.id,
        author,
      })
    );
    if (res) {
      setActiveThreadId(res.threadId);
      setAgentDrawerOpen(true);
    }
  };

  // Context
  const handleResolveSuggestion = (docId: string, sugId: string, action: 'accepted' | 'rejected') => {
    setContextDocs((prev) =>
      prev.map((r) => {
        if (r.id !== docId) return r;
        const target = r.suggestions.find((s) => s.id === sugId);
        return {
          ...r,
          updatedAt: 'Just now',
          updatedBy: currentUser.name,
          blocks:
            action === 'accepted' && target ? [...r.blocks, { heading: 'Confirmed update', body: target.afterText }] : r.blocks,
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
              comments: [...r.comments, { id: `c-${Date.now()}`, author: currentUser.name, timestamp: 'Just now', body, resolved: false }],
            }
          : r
      )
    );
  };

  // Tasks
  const handleUpdateTaskStatus = (taskId: string, status: TaskStatus) => {
    setTasks((prev) => prev.map((w) => (w.id === taskId ? { ...w, status } : w)));
  };

  const handleUpdateTaskMeta = (taskId: string, patch: { assigneeId?: MemberId; dueDate?: string }) => {
    setTasks((prev) => prev.map((w) => (w.id === taskId ? { ...w, ...patch } : w)));
  };

  const handleToggleChecklistItem = (taskId: string, itemId: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId ? { ...w, checklist: w.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)) } : w
      )
    );
  };

  const handleAddChecklistItem = (taskId: string, text: string) => {
    setTasks((prev) =>
      prev.map((w) => (w.id === taskId ? { ...w, checklist: [...w.checklist, { id: `ck-${Date.now()}`, text, done: false }] } : w))
    );
  };

  const handleAddTaskComment = (taskId: string, body: string) => {
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId
          ? { ...w, comments: [...w.comments, { id: `tc-${Date.now()}`, authorId: currentUserId, timestamp: 'Just now', body }] }
          : w
      )
    );
  };

  const handleCreateTask = (title: string, milestone: string, assigneeId: MemberId, dueDate?: string) => {
    const task: TaskItem = {
      id: nextTaskId(),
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
    };
    setTasks((prev) => [task, ...prev]);
  };

  const handleDispatchTaskInChat = async (task: TaskItem, runnerId: AgentModelId) => {
    const existing = threads.find((t) => t.linkedTaskId === task.id);
    if (existing) {
      setActiveThreadId(existing.id);
      setActiveModule('agents');
      return;
    }
    const res = await call(() =>
      post<{ threadId: string } & WithChanges>(`/api/tasks/${encodeURIComponent(task.id)}/dispatch`, { runnerId, author })
    );
    if (res) {
      setActiveThreadId(res.threadId);
      setActiveModule('agents');
      showNotice(`${runners[runnerId]?.name ?? 'Agent'} started ${task.id} in an isolated worktree`);
    }
  };

  const handleSwitchTaskRunner = (taskId: string, runnerId: AgentModelId) => {
    const linked = threads.find((t) => t.linkedTaskId === taskId);
    if (linked && live) {
      void handleChangeThreadRunner(linked.id, runnerId);
      return;
    }
    setTasks((prev) =>
      prev.map((w) =>
        w.id === taskId ? { ...w, runnerId, handoffNote: w.handoffNote ? { ...w.handoffNote, switchedTo: runnerId } : undefined } : w
      )
    );
    showNotice(`Switched runner to ${runners[runnerId]?.name ?? runnerId}`);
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

  const handleMergePr = async (taskId: string) => {
    const res = await call(() => post<{ note: string } & WithChanges>(`/api/tasks/${encodeURIComponent(taskId)}/merge`, {}));
    if (res) showNotice(res.note);
  };

  // Feedback
  const handleUpdateFeedbackStatus = (id: string, status: FeedbackItem['status']) => {
    setFeedback((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)));
  };

  const handleCreateTaskFromFeedback = async (item: FeedbackItem) => {
    const res = await call(() =>
      post<{ taskId: string } & WithChanges>(`/api/feedback/${encodeURIComponent(item.id)}/create-task`, { assigneeId: currentUserId })
    );
    if (res) showNotice(`Created ${res.taskId} on the Tasks board`);
  };

  const handleAddFeedback = async (reporter: string, content: string) => {
    await call(() => post<WithChanges>('/api/feedback', { projectId, reporter, content }));
  };

  const markOnboarded = () => {
    if (!live) return;
    ws.setOnboardingComplete(true);
    post('/api/auth/onboarding', { complete: true }).catch(() => undefined);
  };

  const finishOnboarding = async (path: 'canvas' | 'import', takeTour: boolean, driveUrl: string, projectName: string) => {
    setOnboardingOpen(false);
    markOnboarded();
    if (path === 'import') {
      setImportDriveUrl(driveUrl);
      setImportOpen(true);
      return;
    }
    try {
      const id = await createProject(projectName);
      if (id && driveUrl && live) await linkMirror(id, driveUrl);
      if (takeTour) setTourOpen(true);
    } catch (e) {
      showNotice((e as Error).message);
    }
  };

  // Steps point at elements tagged with data-tour; `module` switches the view first.
  const tourSteps: TourStep[] = [
    { target: 'projects', title: 'Projects', body: 'Every project has its own canvas, docs, blueprint, tasks and files. Switch, create or import projects here.' },
    { target: 'nav-canvas', module: 'canvas', title: 'Canvas', body: 'Sketch the idea with your team. Add notes, drop files, or ask a model to draft a wireframe, visual or document.' },
    { target: 'canvas-prompt', module: 'canvas', title: 'Ask a model to draft', body: 'Type what you want, pick Note, Wireframe, Visual or File, and choose which model writes it.' },
    { target: 'finalize', module: 'canvas', title: 'Finalize design', body: 'When the board looks right, a model asks a few questions, then writes the docs, an architecture map and milestone tasks.' },
    { target: 'nav-context', module: 'context', title: 'Context', body: 'Product docs live here. Agents suggest edits as tracked changes that you accept or reject.' },
    { target: 'nav-blueprints', module: 'blueprints', title: 'Blueprints', body: 'An interactive map of the system. Double-click a box to zoom in, or ask the project agent about any part.' },
    { target: 'nav-tasks', module: 'tasks', title: 'Tasks', body: 'Milestone tasks on a board. Open a task and dispatch it to Claude, Codex or Gemini. Each one works on its own branch and opens a pull request.' },
    { target: 'nav-agents', module: 'agents', title: 'Agents', body: 'Every conversation with a model lives here. When an agent needs a decision it asks inline, and your answer goes into Context.' },
    { target: 'nav-files', module: 'files', title: 'Files', body: 'Upload files, or mirror a Google Drive or SharePoint folder both ways.' },
    { target: 'nav-feedback', module: 'feedback', title: 'Feedback', body: 'Collect reports from your users through the reporting API and turn any of them into a task.' },
    { target: 'setup', title: 'AI accounts', body: 'Connect Claude, Codex and Gemini with a CLI sign-in or an API key. Add more than one account per provider and Strata moves to the next one when an account hits its limit.' },
    { target: 'share', title: 'Share and invite', body: 'Keep the workspace to yourself, or switch to Team to invite people and share it from this computer or a server. Everyone on the same server sees the same canvas and board live.' },
  ];

  const sharedModals = (
    <>
      <ImportProjectModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onCompleteImport={handleCompleteImport}
        loadPrompt={live ? () => api<{ prompt: string }>('/api/import/prompt').then((r) => r.prompt) : undefined}
        defaultDriveUrl={importDriveUrl}
      />
      <OnboardingModal
        open={onboardingOpen}
        providers={providers}
        onConnect={connectProvider}
        onDisconnect={disconnectProvider}
        onAddAccount={addAiAccount}
        onRemoveAccount={removeAiAccount}
        onFinishPath={(path, tour, driveUrl, name) => void finishOnboarding(path, tour, driveUrl, name)}
        onClose={() => {
          setOnboardingOpen(false);
          markOnboarded();
        }}
      />
      {session && (
        <ShareModal
          open={shareOpen}
          session={session}
          onClose={() => setShareOpen(false)}
          onChanged={async () => {
            await refreshSession?.();
          }}
        />
      )}
      <NewProjectModal open={newProjectOpen} onClose={() => setNewProjectOpen(false)} onCreate={async (name) => void (await createProject(name))} />
      {notice && (
        <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-32px)] px-3.5 py-2 rounded-[8px] bg-elevated border border-strong text-[12.5px] text-primary">
          {notice}
        </div>
      )}
    </>
  );

  if (!activeProject) {
    if (ws.status === 'loading') return <div className="h-screen w-screen bg-canvas text-muted flex items-center justify-center text-[13px]">Loading workspace</div>;
    return (
      <div className="min-h-screen w-full bg-canvas text-primary flex items-center justify-center p-4">
        <div className="w-full max-w-[440px] space-y-5">
          <div>
            <h1 className="text-[20px] font-semibold">Welcome, {currentUser.name}</h1>
            <p className="text-[13px] text-secondary mt-1 leading-relaxed">There are no projects yet. Start one on a blank canvas, or bring in a codebase you already have.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setNewProjectOpen(true)} className="h-9 px-4 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer">
              New project
            </button>
            <button onClick={() => setImportOpen(true)} className="h-9 px-4 rounded-[8px] bg-surface border border-hairline hover:border-strong text-[13px] text-primary cursor-pointer">
              Import existing project
            </button>
            <button
              onClick={() => {
                void refreshProviders();
                setOnboardingOpen(true);
              }}
              className="h-9 px-4 rounded-[8px] text-[13px] text-secondary hover:text-primary cursor-pointer"
            >
              Connect AI accounts
            </button>
          </div>
        </div>
        {sharedModals}
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-canvas text-primary">
      <Sidebar
        projects={projects}
        activeProject={activeProject}
        onSelectProject={selectProject}
        onStartOnboardingDemo={startOnboardingDemo}
        onOpenSetupGuide={() => {
          void refreshProviders();
          setOnboardingOpen(true);
        }}
        onOpenImportProject={() => setImportOpen(true)}
        onOpenConnectors={() => setConnectorsOpen(true)}
        activeModule={activeModule}
        onSelectModule={(mod) => {
          setActiveModule(mod);
          setSelectedItemId(undefined);
          if (mod === 'agents' || mod === 'canvas') setAgentDrawerOpen(false);
        }}
        counts={counts}
        members={members}
        currentUser={currentUser}
        onSwitchUser={signedIn ? undefined : setCurrentUserId}
        onOpenShare={() => setShareOpen(true)}
        accessMode={session?.mode ?? 'local'}
        onSignOut={
          signedIn
            ? async () => {
                await accessApi.logout().catch(() => undefined);
                window.location.assign('/');
              }
            : undefined
        }
        onStartTour={() => setTourOpen(true)}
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
        />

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
                members={members}
                runners={runners}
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
                onDeleteNode={handleDeleteNode}
                finalize={finalizeApi}
                cursors={ws.cursors}
                onCursorMove={(x, y) => ws.sendCursor(x, y, currentUser.name)}
              />
            )}

            {activeModule === 'agents' && (
              <AgentsView
                threads={projThreads}
                activeThreadId={activeDrawerThread?.id || ''}
                onSelectThread={setActiveThreadId}
                onCreateThread={handleCreateThread}
                runners={runners}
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
                exportHref={live ? (id) => `/api/context/${encodeURIComponent(id)}/export` : undefined}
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
                members={members}
                runners={runners}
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
                onUpdateCloudMirror={(url) => void linkMirror(projectId, url)}
                onSyncNow={handleSyncCloudNow}
                onAskAboutFile={(file) =>
                  void handleAskInDrawer(`Read "${file.name}" from Files and summarize how it impacts our current Tasks.`, file.name)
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
                reportingKey={reportingKey}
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
                  runners={runners}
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
        onToggleConnector={(id) => void handleToggleConnector(id)}
        onAddMcpUrl={(url, token) => void handleAddMcpUrl(url, token)}
        onRefreshConnector={(id) => void handleToggleConnector(id)}
        onRemoveConnector={(id) => void handleRemoveConnector(id)}
      />

      {sharedModals}
      <Tour
        open={tourOpen}
        steps={tourSteps}
        onStep={(step) => {
          if (step.module) setActiveModule(step.module);
        }}
        onClose={() => setTourOpen(false)}
      />
    </div>
  );
}
