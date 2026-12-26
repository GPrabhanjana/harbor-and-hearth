import type { PublicState } from "./game";
import type { Envelope, RoomReply, RoomRequest } from "./room-host";
export type RoomSession={code:string;token:string;playerId:string};
export type Connection="connecting"|"connected"|"reconnecting";
type Send=(request:RoomRequest)=>Promise<RoomReply>;
type Observer={state:(state:PublicState)=>void;connection:(value:Connection,detail:string)=>void;busy:(busy:boolean)=>void;error:(message:string)=>void;recovered?:(type:string)=>void;ended?:(message:string)=>void};
class Rejected extends Error {status:number;constructor(message:string,status:number){super(message);this.status=status;}}
/** One in-flight mutation per seat. Retried mutations retain their original ID and revision. */
export class RoomClient {
  session:RoomSession; state:PublicState|null; pending:Envelope|null=null; locked=false; reading=false; closed=false; latest=0;
  observer:Observer; send:Send; connection:Connection="connecting";
  constructor(session:RoomSession,state:PublicState|null,observer:Observer,send:Send){this.session=session;this.state=state;this.observer=observer;this.send=send;}
  stop(){this.closed=true;this.observer={state:()=>{},connection:()=>{},busy:()=>{},error:()=>{}};}
  status(value:Connection,detail=""){this.connection=value;if(!this.closed)this.observer.connection(value,detail);}
  merge(value:PublicState){
    if(this.closed)return;
    if(value.code!==this.session.code||value.me!==this.session.playerId||!Number.isSafeInteger(value.revision))throw new Error("The host returned a different table");
    if(!this.state||value.revision>=this.state.revision){this.state=value;this.observer.state(value);}
  }
  async request(action?:Envelope){
    const {status,body:raw}=await this.send({token:this.session.token,...(action?{action}:{})});
    const body=raw as PublicState&{error?:string;state?:PublicState};
    if(status!==200){
      if(body?.state)this.merge(body.state);
      if(status>=500)throw new Error(body?.error||"The host's game had a problem");
      throw new Rejected(body?.error||"Request was rejected",status);
    }
    this.merge(body);return body;
  }
  /** The host says the table moved on. Catch up now, or right after whatever is in progress. */
  notify(revision:number){this.latest=Math.max(this.latest,revision);this.catchUp();}
  catchUp(){
    if(this.closed||this.locked||this.reading||this.pending||this.connection!=="connected"||!this.state||this.state.revision>=this.latest)return;
    this.latest=0;void this.synchronize();
  }
  /** 401 is final: this seat is no longer in the room, so asking again cannot help. */
  rejected(e:Rejected){
    const ended=e.status===401;
    this.pending=null;this.observer.error(e.message);this.status(ended?"reconnecting":"connected");
    if(ended)this.observer.ended?.(e.message);
  }
  async synchronize(){
    if(this.closed||this.locked||this.reading)return;
    this.reading=true;
    const recovering=!!this.pending;
    if(recovering){this.locked=true;this.observer.busy(true);}
    try{
      if(this.pending){const type=this.pending.type;await this.request(this.pending);this.pending=null;this.observer.recovered?.(type);}
      else await this.request();
      if(!this.pending)this.status("connected");
      if(recovering)this.observer.error("");
    }catch(e){
      if(e instanceof Rejected)this.rejected(e);
      else this.status("reconnecting",e instanceof Error?e.message:"");
    }finally{this.reading=false;if(recovering)this.locked=false;if(!this.closed&&!this.locked)this.observer.busy(!!this.pending);this.catchUp();}
  }
  async action(type:string,data:unknown={}):Promise<boolean>{
    if(this.closed||this.locked||this.pending||!this.state||this.connection!=="connected")return false;
    this.locked=true;this.observer.busy(true);this.observer.error("");
    this.pending={type,data,requestId:crypto.randomUUID(),expectedRevision:this.state.revision};
    try{
      await this.request(this.pending);this.pending=null;this.status("connected");return true;
    }catch(e){
      if(e instanceof Rejected)this.rejected(e);
      else{this.status("reconnecting",e instanceof Error?e.message:"");this.observer.error("Connection interrupted. Confirming your last move before accepting another.");}
      return false;
    }finally{this.locked=false;if(!this.closed)this.observer.busy(!!this.pending);this.catchUp();}
  }
}
