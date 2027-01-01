"use client";
import { useState } from "react";
import { Alert, Badge, Checkbox, Group, Paper, Stack, Table, Text, Title } from "@mantine/core";

type Period={value:number|null;start:string|null;end:string|null};
type Comparison={benchmark:number;excess_pp:number};
type Risk={volatility_pct:number|null;monthly_max_drawdown_pct:number|null;rolling_1y:{count:number;min:number;median:number;max:number;positive_pct:number}|null};
export type Benchmark={id:number;name:string;source:string;min_date:string;max_date:string;rows:number};
export type Performance={method:string;as_of:string;notice:string;groups:{name:string;weight_pct:number;benchmark:Benchmark|null;plans:{scheme:string;plan:string;code?:string;option?:string;reason?:string;batches:number[];returns?:Record<string,Period>;comparisons?:Record<string,Comparison>;risk?:Risk;observation_count?:number;first_date?:string;last_date?:string}[]}[]};
const periods=["1M","3M","6M","1Y","3Y","5Y"];
const pct=(n:number|null|undefined)=>n==null?"—":n.toFixed(2)+"%";
export default function PerformancePanel({result,preview=false,selection}:{result:Performance;preview?:boolean;selection?:string[]}){
 const [local,setChosen]=useState(["1Y","3Y","5Y","Benchmark","Volatility","Drawdown","Rolling"]);
 const allowed=selection?[...(selection.includes("returns")||selection.includes("benchmark")?periods:[]),...(selection.includes("benchmark")?["Benchmark"]:[]),...(selection.includes("risk")?["Volatility","Drawdown"]:[]),...(selection.includes("rolling")?["Rolling"]:[])]:[...periods,"Benchmark","Volatility","Drawdown","Rolling"];
 const chosen=local.filter(x=>allowed.includes(x));
 const active=periods.filter(p=>chosen.includes(p));
 const count=result.groups.flatMap(g=>g.plans).filter(p=>Object.values(p.returns??{}).some(r=>r.value!=null)).length;
 const total=result.groups.reduce((n,g)=>n+g.plans.length,0);
 return <Stack gap="md">
  <Group justify="space-between"><Title order={4}>Scheme performance & risk</Title><Badge color={count?"teal":"gray"} variant="light">{count}/{total} plans with historical returns</Badge></Group>
  <Text c="dimmed" size="sm">As of {result.as_of}. Scheme-level review; plan-specific Growth NAV performance is shown separately.</Text>
  {preview&&<Alert color="blue" variant="light">Historical NAV and benchmark data have not been loaded. Metrics require authorised market data imports; no illustrative returns are assigned to real funds.</Alert>}
  <Checkbox.Group label="Select review parameters" value={chosen} onChange={setChosen}><Group gap="sm" mt="xs">{allowed.map(p=><Checkbox size="sm" key={p} value={p} label={p}/>)}</Group></Checkbox.Group>
  {selection?.includes("category")&&<Alert color="yellow">Category peer data is not yet available.</Alert>}
  {result.groups.map((g,i)=><Paper key={i} withBorder p="md"><Stack gap="xs">
   <Group justify="space-between"><Text fw={650}>{g.name}</Text><Text size="sm" c="dimmed">Statement weight {g.weight_pct}%</Text></Group>
   {chosen.includes("Benchmark")&&<Text size="xs" c="dimmed">{g.benchmark?g.benchmark.name+" · "+g.benchmark.source:"Benchmark not selected"}</Text>}
   <Table.ScrollContainer minWidth={580}><Table verticalSpacing="sm"><Table.Thead><Table.Tr><Table.Th>Plan / code</Table.Th>{active.map(p=><Table.Th key={p}>{p}</Table.Th>)}{chosen.includes("Volatility")&&<Table.Th>Volatility (3Y)</Table.Th>}{chosen.includes("Drawdown")&&<Table.Th>Monthly drawdown (3Y)</Table.Th>}{chosen.includes("Rolling")&&<Table.Th>1Y rolling median</Table.Th>}</Table.Tr></Table.Thead><Table.Tbody>
    {g.plans.map((p,j)=><Table.Tr key={j}><Table.Td><Text fw={500} size="sm">{p.plan||"Unknown"}{p.option?" · "+p.option:""}</Text><Text size="xs" c="dimmed">{p.code||"Unmatched"}</Text>{p.reason&&<Text size="xs" c="dimmed">{p.reason}</Text>}</Table.Td>
    {active.map(k=><Table.Td key={k}><Text size="sm" title={p.returns?.[k]?.start? p.returns[k].start+" – "+p.returns[k].end:undefined}>{pct(p.returns?.[k]?.value)}</Text>{chosen.includes("Benchmark")&&<Text size="xs" c="dimmed">{p.comparisons?.[k]?"TRI "+pct(p.comparisons[k].benchmark)+" · "+p.comparisons[k].excess_pp.toFixed(2)+" pp excess":"TRI —"}</Text>}</Table.Td>)}
    {chosen.includes("Volatility")&&<Table.Td>{pct(p.risk?.volatility_pct)}</Table.Td>}{chosen.includes("Drawdown")&&<Table.Td>{pct(p.risk?.monthly_max_drawdown_pct)}</Table.Td>}{chosen.includes("Rolling")&&<Table.Td>{pct(p.risk?.rolling_1y?.median)}{p.risk?.rolling_1y&&<Text size="xs" c="dimmed">Range {pct(p.risk.rolling_1y.min)} to {pct(p.risk.rolling_1y.max)} · {p.risk.rolling_1y.count} windows</Text>}</Table.Td>}</Table.Tr>)}
   </Table.Tbody></Table></Table.ScrollContainer>
   {!preview&&g.plans.some(p=>p.observation_count!=null)&&<details><summary>Data coverage</summary>{g.plans.map((p,j)=><Text key={j} size="xs">{p.plan}: {p.observation_count??0} observations · {p.first_date??"—"} to {p.last_date??"—"} · NAV batches {p.batches.join(", ")||"—"}</Text>)}</details>}
  </Stack></Paper>)}
  <Text size="xs" c="dimmed">{result.notice} Past performance does not indicate future returns.</Text>
 </Stack>
}
