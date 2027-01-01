"use client";
import {useState} from "react";
import {Alert,Badge,Button,Checkbox,Group,Paper,Progress,SimpleGrid,Stack,Text,TextInput,Title,NativeSelect} from "@mantine/core";
import {analyses,analysisIds,reportSections,visibleStages,visit,type Preferences,type Template,type WorkspaceState,type Stage} from "./workspace";
export function WorkspaceNav({state,change,readOnly=false,saving=false}:{state:WorkspaceState;change:(s:WorkspaceState)=>void;readOnly?:boolean;saving?:boolean}){
 const steps=visibleStages(state);
 const visited=steps.filter(s=>state.visited.includes(s)).length;
 const active=steps.indexOf(state.stage);
 return <Paper withBorder p="md"><Stack gap="sm">
   <Group justify="space-between"><Title order={4}>Review workflow</Title><Group><Text size="sm" c="dimmed">{visited}/{steps.length} sections visited</Text><Badge variant="light" color={saving?"orange":"teal"}>{readOnly?"Read only":saving?"Saving…":"Draft saved"}</Badge></Group></Group>
   <Progress value={100*visited/steps.length} color="orange"/>
   <Group gap="xs">{steps.map(s=><Button key={s} size="compact-sm" variant={s===state.stage?"filled":"light"} color={s===state.stage?"orange.7":"indigo"} onClick={()=>change(visit(state,s))}>{s}</Button>)}</Group>
   <Group justify="space-between"><Button variant="subtle" disabled={active<=0} onClick={()=>change(visit(state,steps[active-1]))}>← Previous</Button><Button variant="light" disabled={active<0||active>=steps.length-1} onClick={()=>change(visit(state,steps[active+1]))}>Next →</Button></Group>
 </Stack></Paper>
}
export function AnalysisChooser({state,change,prefs,saveTemplate,removeTemplate,setDefaults,manager,locked=false}:{state:WorkspaceState;change:(s:WorkspaceState)=>void;prefs:Preferences;saveTemplate:(t:Template)=>void;removeTemplate:(name:string)=>void;setDefaults:(t:Template)=>void;manager:boolean;locked?:boolean}){
 const [name,setName]=useState(""),[choice,setChoice]=useState("");
 const cfg={analysis:state.analysis,report_sections:state.report_sections};
 const groups=Array.from(new Set(analyses.map(a=>a.group)));
 return <Stack gap="md">
 <Group justify="space-between"><Title order={3}>Choose analyses</Title><Badge variant="light">{state.analysis.length} / {analysisIds.length} selected</Badge></Group>
 <Group><Button size="sm" variant="light" disabled={locked} onClick={()=>change({...state,analysis:[...analysisIds]})}>Select all</Button><Button size="sm" variant="subtle" disabled={locked} onClick={()=>change({...state,analysis:[]})}>Clear all</Button><Button size="sm" variant="light" disabled={locked} onClick={()=>change({...state,...prefs.defaults})}>Apply management defaults</Button></Group>
 <SimpleGrid cols={{base:1,sm:2}}>{groups.map(group=><Paper key={group} withBorder p="md"><Stack gap="xs"><Text fw={650}>{group}</Text>{analyses.filter(a=>a.group===group).map(a=><Checkbox key={a.id} label={a.label} checked={state.analysis.includes(a.id)} disabled={locked} onChange={e=>change({...state,analysis:e.currentTarget.checked?[...state.analysis,a.id]:state.analysis.filter(x=>x!==a.id)})}/>)}</Stack></Paper>)}</SimpleGrid>
 <Title order={4}>Report inclusion</Title><Text size="sm" c="dimmed">Separate from analysis selection. Choose what appears in the report.</Text>
 <SimpleGrid cols={{base:1,sm:3}}>{reportSections.map(s=><Checkbox key={s} label={s} checked={state.report_sections.includes(s)} disabled={locked} onChange={e=>change({...state,report_sections:e.currentTarget.checked?[...state.report_sections,s]:state.report_sections.filter(x=>x!==s)})}/>)}</SimpleGrid>
 {!locked&&<Paper withBorder p="md"><Stack><Title order={4}>Review templates</Title><Group align="end"><NativeSelect label="Saved template" data={[{label:"Select template",value:""},...prefs.templates.map(t=>({label:t.name,value:t.name}))]} value={choice} onChange={e=>setChoice(e.currentTarget.value)}/><Button disabled={!choice} variant="light" onClick={()=>{const t=prefs.templates.find(x=>x.name===choice);if(t)change({...state,analysis:t.analysis,report_sections:t.report_sections})}}>Apply</Button><Button disabled={!choice} variant="subtle" color="red" onClick={()=>{removeTemplate(choice);setChoice("")}}>Delete</Button></Group><Group align="end"><TextInput label="Template name" value={name} maxLength={60} onChange={e=>setName(e.currentTarget.value)}/><Button disabled={!name.trim()} onClick={()=>{saveTemplate({name:name.trim(),...cfg});setName("")}}>Save template</Button>{manager&&<Button variant="light" onClick={()=>setDefaults({name:"Management defaults",...cfg})}>Publish as management default</Button>}</Group></Stack></Paper>}
 </Stack>
}
export function InputException({state,missing}:{state:WorkspaceState;missing?:string[]}){
 return <>{state.input_changed&&<Alert color="yellow" title="Statement changed">Previous analysis and scenarios are not carried forward. Recalculate selected results using the new statement.</Alert>}{!!missing?.length&&<Alert color="yellow" title="Needs attention">{missing.join(" · ")}</Alert>}</>
}
