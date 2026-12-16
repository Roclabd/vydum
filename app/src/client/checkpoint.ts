/** Zero-based stage within the private draft. Public runs have no writer. */
export type Checkpoint = {draftId?:string; stage:number; change:(stage:number)=>void};
