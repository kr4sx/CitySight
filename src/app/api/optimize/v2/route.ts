import {handle,planning} from "@/lib/optimization/request";
import {InputError} from "@/lib/optimization/spatial";
import {surface} from "@/lib/optimization/v2/surface";
export function POST(req:Request){
 return handle(req,planning,r=>{
  if(r.operation!=="demand")throw new InputError("Planning operation pending integration",503);
  return {version:"2",operation:r.operation,datasetMode:r.dataset.mode,warnings:r.dataset.warnings,surface:surface(r.dataset,r.surface)};
 });
}
