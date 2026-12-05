// Design contract only. No transport, renderer, or permissions implementation.
export type AppId = 'console'|'chat'|'notepad'|'finder'|'settings'|'movies'|string;
export type Task = {id:string; appId:AppId; title:string; visibility:'visible'|'hidden'; presentation:'window'|'fullscreen'; bounds?:{x:number;y:number;width:number;height:number}; dirty?:boolean};
export type Workspace = {tasks:Task[]; activeTaskId?:string; surface:'desktop'|'task'; pins:['console','desktop','apps']; lastActiveTaskId?:string};
// Focus is derived from activeTaskId + visible; pin is independent of task existence.
export type RoomContext = {kind:'local'; authenticatedHostId:string; channelId:string}|{kind:'fleet'; channelId:string};
export type Metric = 'cpu'|'load'|'memory'|'disk'|'battery'|'network';
export type LocalMetric = {metric:Metric; state:'loading'|'ready'|'stale'|'unavailable'|'unsupported'|'offHost'; label:string; value?:string; sampledAt?:string};
export type Job = {id:string; roomId:string; state:'queued'|'running'|'awaitingConfirmation'|'completed'|'failed'|'cancelled'|'interrupted'; summary:string; canCancel:boolean};
export type Notice = {id:string; eventId:string; kind:'update'|'job'|'error'; title:string; description:string; createdAt:string; read:boolean; dismissed:boolean; target:{app:'console';roomId:string;jobId?:string}|{app:'settings';section:'updates'|'connection'}};
// Persist task metadata, read/dismiss state and preferences only; content remains app-owned.
