export const analyses=[
 {id:"valuation",label:"Portfolio valuation",group:"Portfolio"},
 {id:"cashflows",label:"Cash flows & gains",group:"Portfolio"},
 {id:"sip",label:"SIP behaviour",group:"Portfolio"},
 {id:"xirr",label:"Investor returns (XIRR)",group:"Portfolio"},
 {id:"returns",label:"Scheme returns",group:"Performance"},
 {id:"benchmark",label:"Benchmark comparison",group:"Performance"},
 {id:"category",label:"Category comparison",group:"Performance"},
 {id:"risk",label:"Risk-adjusted metrics",group:"Performance"},
 {id:"rolling",label:"Rolling returns & consistency",group:"Performance"},
 {id:"allocation",label:"Asset allocation",group:"Exposure"},
 {id:"amc",label:"AMC concentration",group:"Exposure"},
 {id:"stock",label:"Stock & issuer exposure",group:"Exposure"},
 {id:"sector",label:"Sector & market-cap exposure",group:"Exposure"},
 {id:"overlap",label:"Portfolio overlap",group:"Exposure"},
 {id:"sif",label:"SIF long / short exposure",group:"Exposure"},
 {id:"health",label:"Portfolio health score",group:"Decision support"},
 {id:"research",label:"Scheme evaluation",group:"Decision support"},
 {id:"shortlist",label:"Replacement shortlist",group:"Decision support"},
 {id:"rebalance",label:"Rebalancing & cost estimates",group:"Decision support"},
] as const;
export const analysisIds=analyses.map(a=>a.id);
export const reportSections=["Summary","Holdings","Valuation","Scenario","Performance & risk","Overlap & exposure","Health score"];
export const stages=["Overview","Statement","Analysis selection","Holdings","Valuation & SIP","Performance & risk","Overlap & exposure","Health score","Alternatives","Rebalance model","Report","Follow-up"] as const;
export type Stage=typeof stages[number];
export type WorkspaceState={revision:number;stage:Stage;analysis:string[];report_sections:string[];visited:Stage[];input_changed:boolean};
export type Template={name:string;analysis:string[];report_sections:string[]};
export type Preferences={templates:Template[];defaults:Pick<Template,"analysis"|"report_sections">};
export const defaultPreferences:Preferences={templates:[],defaults:{analysis:[...analysisIds],report_sections:[...reportSections]}};
export function freshWorkspace(defaults=defaultPreferences.defaults):WorkspaceState{return {revision:0,stage:"Overview",analysis:[...defaults.analysis],report_sections:[...defaults.report_sections],visited:["Overview"],input_changed:false}}
export function visit(w:WorkspaceState,stage:Stage):WorkspaceState{return {...w,stage,visited:Array.from(new Set([...w.visited,stage]))}}
export function replaceStatement(w:WorkspaceState):WorkspaceState{return {...w,stage:"Statement",visited:["Statement"],input_changed:true}}
export function enabled(w:WorkspaceState,ids:readonly string[]){return ids.some(id=>w.analysis.includes(id))}
export const analysisByStage:Partial<Record<Stage,string[]>>={
 "Valuation & SIP":["cashflows","sip","xirr","valuation"],
 "Performance & risk":["returns","benchmark","category","risk","rolling"],
 "Overlap & exposure":["allocation","amc","stock","sector","overlap","sif"],
 "Health score":["health"],
 "Alternatives":["research","shortlist"],
 "Rebalance model":["rebalance"],
};
export const visibleStages=(w:WorkspaceState)=>stages.filter(s=>!analysisByStage[s]||enabled(w,analysisByStage[s]!));
