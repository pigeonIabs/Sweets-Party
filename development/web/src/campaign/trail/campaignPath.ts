import { available, cleared, nextStage } from "../../game/campaign";
import { hasReveal, stageById, STAGES, type Stage, type StageId } from "../../game/stages";
import type { SoloProgress } from "../../game/soloExperience";
import { isBoss, isPassage, routes, type Place } from "./routes";
import { stops, type CampaignDoors, type Tour } from "./tour";

export function stageAt(place:Place,index:number) {
  const route=routes[place];
  if(!route.doors[index]||isPassage(route,index))return;
  return STAGES.find(stage=>stage.world===route.world&&stage.door===(place==="void"?3:index));
}

export function locationOf(stage:Stage) {
  return stage.id==="dark" ? {place:"void" as const,index:1} : {place:stops[stage.world-1],index:stage.door};
}

type Book=Pick<SoloProgress,"stages">;
export class CampaignPath implements CampaignDoors {
  constructor(public progress:Book, public saved:Stage|undefined,
    private start:(stage:Stage)=>void){}

  private admitted(stage:Stage) {
    return available(this.progress.stages,stage);
  }

  canVisit(place:Place) {
    return place==="grove"||STAGES.some(stage=>stage.world===routes[place].world&&
      (place!=="void"||stage.id==="dark")&&this.admitted(stage));
  }

  lock(place:Place,index:number) {
    const stage=stageAt(place,index);
    if(!stage||this.admitted(stage))return "";
    return "Clear stage "+nextStage(this.progress.stages).number+" first";
  }

  play(place:Place,index:number) {
    const stage=stageAt(place,index);
    if(stage&&this.admitted(stage))this.start(stage);
  }

  sync(scene:Tour,revealing?:StageId){
    for(const stage of STAGES){
      const {place,index}=locationOf(stage);
      const record=scene.visited[place];
      const won=stage.id!==revealing&&cleared(this.progress.stages,stage);
      if(won)record.doors.add(index);
      else record.doors.delete(index);
      if(isBoss(routes[place],index))record.boss=won;
    }
    scene.path.limit=scene.end;
  }

  mount(scene:Tour,selected:Stage,reveal?:StageId){
    scene.campaign=this;
    const stage=this.canVisit(locationOf(selected).place)?selected:nextStage(this.progress.stages);
    const {place,index}=locationOf(stage);
    const show=stage.id===reveal&&hasReveal(stage)&&cleared(this.progress.stages,stage);
    this.sync(scene,show?stage.id:undefined);
    const fresh=stage.door===0&&!this.progress.stages[stage.id]&&stage.id!==this.saved?.id;
    // Leave the player beside the door they cleared, with the next
    // challenge selected. Returning to a save still goes to its own door.
    const previous=stageById(reveal);
    const walkOn=previous&&previous.world===stage.world&&previous.number+1===stage.number&&
      !hasReveal(previous)&&cleared(this.progress.stages,previous);
    scene.load(place,walkOn?previous.door:fresh?-1:index,false,walkOn?24:-10);
    if(walkOn&&previous.id==="hills")scene.clue={kind:"gold",age:0};
    if(show&&stage.id==="clock")scene.pumpClear();
    else if(show)scene.animateDoor(index,true);
    return stage;
  }
}
