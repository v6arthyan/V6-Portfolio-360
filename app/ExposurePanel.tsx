"use client";
import { useState } from "react";
import { Alert, Badge, Checkbox, Group, Paper, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
type ExposureRow={label:string;long_pct:number;short_pct:number;net_pct:number;gross_pct:number};
export type Disclosure={id:number;scheme:string;kind:string;amc:string;code:string;reference_isin:string|null;day:string;source:string};
export type ExposureGroup={index:number;name:string;weight_pct:number;status:string;batch:number|null;reason?:string;source?:string;choices?:{id:number;source:string}[];lookthrough_batches?:number[];unresolved_fund_pct?:number;equity?:ExposureRow};
export type Exposure={method:string;statement_date:string;disclosure_date:string;covered_value:string;portfolio_value:string;coverage_pct:number;complete:boolean;groups:ExposureGroup[];batches:number[];stocks:(ExposureRow&{isin:string;sector:string;market_cap:string;scheme_count:number})[];stock_count:number;duplicate_stock_count:number;top_5_long_pct:number;sectors:ExposureRow[];market_caps:ExposureRow[];assets:ExposureRow[];pairs:{a:string;b:string;shared_stocks:number;overlap_pct:number}[];pair_count:number;sif:(ExposureRow&{scheme:string;portfolio_weight_pct:number})[];notice:string};
const pct=(v:number)=>v.toFixed(2)+"%";
function DataTable({head,body}:{head:string[];body:(string|number)[][]}){
 return <Table.ScrollContainer minWidth={520}><Table verticalSpacing="sm" highlightOnHover data={{head,body}}/></Table.ScrollContainer>
}
function ExposureTable({rows}:{rows:ExposureRow[]}){
 return rows.length?<DataTable head={["Exposure","Long","Short","Net","Gross"]} body={rows.map(x=>[x.label,pct(x.long_pct),pct(x.short_pct),pct(x.net_pct),pct(x.gross_pct)])}/>:<Text c="dimmed" size="sm">No calculated exposure available.</Text>
}
export default function ExposurePanel({result,preview=false,selection}:{result:Exposure;preview?:boolean;selection?:string[]}){
 const [local,setChosen]=useState(["Stock overlap","Stocks","Sectors","Market cap","Asset exposure","SIF"]);
 const allowed=selection?[...(selection.includes("overlap")?["Stock overlap"]:[]),...(selection.includes("stock")?["Stocks"]:[]),...(selection.includes("sector")?["Sectors","Market cap"]:[]),...(selection.includes("allocation")?["Asset exposure"]:[]),...(selection.includes("sif")?["SIF"]:[])]:["Stock overlap","Stocks","Sectors","Market cap","Asset exposure","SIF"];
 const chosen=local.filter(x=>allowed.includes(x));
 const hasData=result.groups.some(g=>g.batch!==null);
 const boxes=[["Disclosure coverage",pct(result.coverage_pct)],["Unique stock ISINs",hasData?String(result.stock_count):"—"],["Common stock ISINs",hasData?String(result.duplicate_stock_count):"—"],["Top 5 long stock exposure",hasData?pct(result.top_5_long_pct):"—"]];
 return <Stack gap="md">
  <Group justify="space-between"><Title order={4}>Portfolio overlap & exposure</Title><Badge color={result.complete?"teal":"orange"} variant="light">{result.complete?"Complete look-through":hasData?"Partial coverage":"Disclosure data required"}</Badge></Group>
  <Text size="sm" c="dimmed">Statement {result.statement_date} · Common disclosure date {result.disclosure_date||"not selected"}</Text>
  {preview?<Alert color="blue" variant="light">AMC holding disclosures have not been loaded. Stock weights and overlap are unavailable until authorised disclosure files are imported by management.</Alert>:!result.complete&&<Alert color="yellow" variant="light">Incomplete look-through. Known exposures are shown against the full original statement value. Missing schemes and unexpanded funds are not counted as zero exposure.</Alert>}
  <SimpleGrid cols={{base:2,md:4}}>{boxes.map(([label,value])=><Paper key={label} bg="#f3f6fa" p="md"><Text c="dimmed" size="xs">{label}</Text><Title order={3}>{value}</Title></Paper>)}</SimpleGrid>
  <Paper withBorder p="md"><Title order={5}>Scheme coverage</Title><DataTable head={["Scheme","Weight","Status","Source / reason"]} body={result.groups.map(g=>[g.name,pct(g.weight_pct),g.status,[g.source,g.reason,g.batch!=null?"Batch #"+g.batch:"",g.unresolved_fund_pct?"Unresolved fund "+pct(g.unresolved_fund_pct):""].filter(Boolean).join(" · ")||"—"])}/></Paper>
  <Checkbox.Group label="Select exposure parameters" value={chosen} onChange={setChosen}><Group gap="sm" mt="xs">{allowed.map(v=><Checkbox size="sm" key={v} value={v} label={v}/>)}</Group></Checkbox.Group>
  {chosen.includes("Stock overlap")&&<Paper p="md" withBorder><Title order={5}>Common long stock exposure between schemes</Title><Text size="xs" c="dimmed">Sum of minimum common long stock weights, as % scheme NAV. Comparable fully expanded equity-bearing schemes only.</Text>{result.pairs.length?<DataTable head={["Scheme A","Scheme B","Common stocks","Overlap"]} body={result.pairs.map(p=>[p.a,p.b,p.shared_stocks,pct(p.overlap_pct)])}/>:<Text size="sm" c="dimmed" mt="sm">No comparable pair available.</Text>}{result.pair_count>100&&<Text size="xs">Top 100 of {result.pair_count} pairs.</Text>}</Paper>}
  {chosen.includes("Stocks")&&<Paper p="md" withBorder><Title order={5}>Underlying stock concentration</Title>{result.stocks.length?<DataTable head={["Stock / ISIN","Schemes","Sector","Long","Short","Net"]} body={result.stocks.map(s=>[s.label+" · "+s.isin,s.scheme_count,s.sector,pct(s.long_pct),pct(s.short_pct),pct(s.net_pct)])}/>:<Text size="sm" c="dimmed">No verified stock exposures.</Text>}{result.stock_count>100&&<Text size="xs">Top 100 of {result.stock_count} stocks by gross exposure.</Text>}</Paper>}
  {chosen.includes("Sectors")&&<Paper p="md" withBorder><Title order={5}>Equity sector exposure</Title><ExposureTable rows={result.sectors}/></Paper>}
  {chosen.includes("Market cap")&&<Paper p="md" withBorder><Title order={5}>Equity market-cap exposure</Title><ExposureTable rows={result.market_caps}/></Paper>}
  {chosen.includes("Asset exposure")&&<Paper p="md" withBorder><Title order={5}>Look-through asset exposure</Title><Text c="dimmed" size="xs">Unexpanded fund allocations are retained separately.</Text><ExposureTable rows={result.assets}/></Paper>}
  {chosen.includes("SIF")&&<Paper p="md" withBorder><Title order={5}>SIF equity long / short exposure</Title><Text c="dimmed" size="xs">Exposure as % of each SIF NAV, not the investor portfolio.</Text>{result.sif.length?<DataTable head={["Strategy","Portfolio weight","Long","Short","Net","Gross"]} body={result.sif.map(s=>[s.scheme,pct(s.portfolio_weight_pct),pct(s.long_pct),pct(s.short_pct),pct(s.net_pct),pct(s.gross_pct)])}/>:<Text size="sm" c="dimmed">No SIF disclosures available.</Text>}</Paper>}
  <Text size="xs" c="dimmed">{result.notice}</Text>
 </Stack>
}
