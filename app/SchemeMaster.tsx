"use client";
import {useEffect,useMemo,useState} from "react";
import {Alert,Button,Group,NativeSelect,Pagination,Paper,SimpleGrid,Stack,Table,Text,TextInput,Title} from "@mantine/core";
import {Search,Download} from "lucide-react";
import {downloadCsv} from "./download";
import {schemes} from "./model";

export type MasterRow={kind:string;code:string;day:string;amc:string;category:string;name:string;plan:string;option:string;isin:string|null;reinvest_isin?:string|null;nav:string};
export type MasterData={rows:MasterRow[];sources:{kind:string;count:number;day:string}[];missing:string[]};
const sample:MasterData={rows:schemes,sources:[],missing:["MF","SIF"]};
const all="All";
const size=50;
export default function SchemeMaster({load,preview=false}:{load?:()=>Promise<MasterData>;preview?:boolean}){
  const [data,setData]=useState<MasterData>(preview?sample:{rows:[],sources:[],missing:[]});
  const [error,setError]=useState(""),[loading,setLoading]=useState(true);
  const [query,setQuery]=useState(""),[amc,setAmc]=useState(all),[category,setCategory]=useState(all),[kind,setKind]=useState(all),[plan,setPlan]=useState(all),[option,setOption]=useState(all),[page,setPage]=useState(1);
  async function refresh(){
    setLoading(true);setError("");
    try {
      const next=load?await load():await fetch(new URL("market-master.json",window.location.href),{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("Feed unavailable");return r.json() as Promise<MasterData>});
      if(!Array.isArray(next.rows)||!Array.isArray(next.sources)||!Array.isArray(next.missing))throw Error("Invalid master data");
      // Keep the pinned sample references only for missing products, never label them as complete.
      setData(preview?{...next,rows:[...next.rows,...schemes.filter(s=>next.missing.includes(s.kind))]}:next);
      setPage(1);
    } catch {setError(preview?"Full AMFI data could not be loaded. Showing the six reference plans only.":"Could not load the scheme master. Please retry.");}
    finally{setLoading(false)}
  }
  useEffect(()=>{void refresh()},[]);
  const choices=(key:"amc"|"category"|"plan"|"option"|"kind")=>[all,...Array.from(new Set(data.rows.map(r=>r[key]))).filter(Boolean).sort()];
  const found=useMemo(()=>{
    const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return data.rows.filter(r=>[["amc",amc],["category",category],["kind",kind],["plan",plan],["option",option]].every(([key,value])=>value===all||r[key as keyof MasterRow]===value)&&words.every(w=>[r.name,r.amc,r.category,r.code,r.isin,r.reinvest_isin,r.plan,r.option].join(" ").toLowerCase().includes(w))).sort((a,b)=>a.name.localeCompare(b.name)||a.plan.localeCompare(b.plan)||a.code.localeCompare(b.code));
  },[data,query,amc,category,kind,plan,option]);
  const pages=Math.max(1,Math.ceil(found.length/size)),current=Math.min(page,pages);
  const change=(setter:(s:string)=>void)=>(e:React.ChangeEvent<HTMLSelectElement>)=>{setter(e.currentTarget.value);setPage(1)};
  const clear=()=>{setQuery("");setAmc(all);setCategory(all);setKind(all);setPlan(all);setOption(all);setPage(1)};
  return <Paper withBorder p="lg"><Stack gap="md">
    <Group justify="space-between"><Title order={3}>AMFI scheme master</Title><Button variant="light" loading={loading} onClick={()=>void refresh()}>Reload list</Button></Group>
    {data.sources.length>0&&<Group>{data.sources.map(s=><Text key={s.kind} size="sm" c="dimmed">{s.kind} · {s.count.toLocaleString("en-IN")} records · latest NAV {s.day}</Text>)}</Group>}
    {error&&<Alert color="yellow">{error}</Alert>}
    {!loading&&data.missing.length>0&&!error&&<Alert color="yellow">Complete feed unavailable for {data.missing.join(", ")}.{preview?" Reference plans shown for unavailable products.":" Refresh the corresponding NAV feed to populate the list."}</Alert>}
    <TextInput label="Search scheme / AMC / code / ISIN" placeholder="e.g. HDFC Flexi Cap, 118955, ICICI or INF…" leftSection={<Search size={18}/>} value={query} onChange={e=>{setQuery(e.currentTarget.value);setPage(1)}}/>
    <SimpleGrid cols={{base:1,sm:2,lg:5}}>
      <NativeSelect label="AMC / provider" data={choices("amc")} value={amc} onChange={change(setAmc)}/>
      <NativeSelect label="Category" data={choices("category")} value={category} onChange={change(setCategory)}/>
      <NativeSelect label="Product" data={choices("kind")} value={kind} onChange={change(setKind)}/>
      <NativeSelect label="Plan" data={choices("plan")} value={plan} onChange={change(setPlan)}/>
      <NativeSelect label="Option" data={choices("option")} value={option} onChange={change(setOption)}/>
    </SimpleGrid>
    <Group justify="space-between"><Text size="sm" fw={600}>{loading?"Loading scheme master…":found.length.toLocaleString("en-IN")+" of "+data.rows.length.toLocaleString("en-IN")+" plans"}</Text><Group><Button variant="subtle" onClick={clear}>Clear filters</Button><Button variant="light" disabled={!found.length} leftSection={<Download size={16}/>} onClick={()=>downloadCsv([["Scheme","AMC","Category","Product","Plan","Option","Code","ISIN","Reinvestment ISIN","NAV","NAV date"],...found.map(r=>[r.name,r.amc,r.category,r.kind,r.plan,r.option,r.code,r.isin,r.reinvest_isin??null,Number(r.nav),r.day])],"V6-AMFI-scheme-master.csv")}>Download results</Button></Group></Group>
    <Table.ScrollContainer minWidth={950}><Table striped highlightOnHover><Table.Thead><Table.Tr>{["Scheme","AMC / provider","Category","Plan","Option","AMFI code","ISIN","NAV (₹)","NAV date"].map(h=><Table.Th key={h}>{h}</Table.Th>)}</Table.Tr></Table.Thead><Table.Tbody>{found.slice((current-1)*size,current*size).map(r=><Table.Tr key={r.kind+":"+r.code}><Table.Td>{r.name}</Table.Td><Table.Td>{r.amc}</Table.Td><Table.Td>{r.category}</Table.Td><Table.Td>{r.plan}</Table.Td><Table.Td>{r.option}</Table.Td><Table.Td>{r.code}</Table.Td><Table.Td>{r.isin??"—"}</Table.Td><Table.Td>{Number(r.nav).toLocaleString("en-IN",{maximumFractionDigits:6})}</Table.Td><Table.Td>{r.day}</Table.Td></Table.Tr>)}</Table.Tbody></Table></Table.ScrollContainer>
    {!found.length&&!loading&&<Text c="dimmed">No matching schemes.</Text>}
    {found.length>0&&<Group justify="space-between"><Text size="sm" c="dimmed">Showing {(current-1)*size+1}–{Math.min(current*size,found.length)} of {found.length.toLocaleString("en-IN")}</Text><Pagination total={pages} value={current} onChange={setPage}/></Group>}
  </Stack></Paper>
}
