import demo from "./demo-data.json";
import {freshWorkspace} from "./workspace";

export const asOf=demo.asOf;
export const clients=demo.clients;
export const schemes=demo.funds;
export const funds=Array.from(new Set(schemes.map(s=>s.name)));
export const sections=["Summary","Holdings","Valuation","Scenario","Performance & risk","Overlap & exposure","Health score"];
export const sources=["CAS PDF","Investwell Mint Excel","Investwell Mint PDF"];
export const initial=clients.map(c=>({date:c.date,source:sources[0],status:"Due",shift:0,notes:"",done:false,parts:sections,workspace:freshWorkspace()}));
export type Review=(typeof initial)[number];
export const money=(v:number)=>"₹"+v.toLocaleString("en-IN",{maximumFractionDigits:2})+" L";
export const rupees=(v:string|number)=>"₹"+Number(v).toLocaleString("en-IN",{maximumFractionDigits:2});
export const colors=["#1e528a","#2ba999","#f79540","#9784cf"];
export const products=["Equity funds","Debt funds","Gold funds","Hybrid SIF"];
export function allocation(w:number[],shift=0){return [w[0]+w[1]+w[2]-shift,w[3]+shift,w[4],w[5]];}
