export type Surface = 'chat' | 'desktop';
export type Integration = 'standalone' | 'home' | 'tv' | 'kiosk';
export type ServiceHealth = 'off' | 'connecting' | 'ready' | 'unavailable' | 'unknown';
export interface TaskState { id: string; appId: string; presentation: 'window'|'fullscreen'; visibility: 'visible'|'hidden'; bounds?: {x:number;y:number;width:number;height:number}; maximized?: boolean; }
export interface WorkspaceState { profile:'A'|'B'|'C'|'D'|'W'; integration:Integration; startupSurface:Surface|'last'; activeSurface:Surface; chatPresentation:'fullscreen'|'window'; appearance:'system'|'light'|'dark'; tasks:TaskState[]; activeTaskId?:string; services:{ipfs:ServiceHealth;mesh:ServiceHealth;chat:ServiceHealth;liveReload:ServiceHealth}; shellHealth:'normal'|'degraded'|'recovered'; }
// Proposal only. Never persist message bodies, document contents, credentials or tokens here.
