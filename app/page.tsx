"use client";
import { useState } from "react";
import Internal from "./internal/page";
import { useLocalStorage } from "@mantine/hooks";
import {
  Avatar,
  Alert,
  Modal,
  FileInput,
  Badge,
  Box,
  Button,
  Checkbox,
  Container,
  Group,
  NativeSelect,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import {
  Plus,
  Upload,
  Download,
  Pencil,
  Search,
  Users,
  Wallet,
  CalendarDays,
  CheckCircle,
} from "lucide-react";
import ReviewPanel, { Breakdown, GridTable } from "./ReviewPanel";
import { asOf, clients, funds, schemes, initial, money, Review, sources } from "./model";
import {downloadCsv,downloadFile} from "./download";
import sampleFiles from "./sample-files.json";
type Client=typeof clients[number];

// One application entry point: production opens the signed-in employee
// workspace; the static review build uses only clearly labelled sample data.
export default function Workspace() {
  return process.env.NEXT_PUBLIC_V6_SAMPLE_MODE === "true" ? <SampleWorkspace/> : <Internal/>;
}
function SampleWorkspace() {
  const [records,setRecords]=useLocalStorage<Client[]>({key:"v6-demo-clients-m10",defaultValue:clients});
  const [savedReviews, setReviews] = useLocalStorage({
    key: "v6-demo-reviews-m06",
    defaultValue: initial,
  });
  const [ratings, setRatings] = useLocalStorage<string[]>({
    key: "v6-demo-ratings-m06",
    defaultValue: funds.map(() => "Not reviewed"),
  });
  const [role, setRole] = useState("Super Admin"),
    [branch, setBranch] = useState("All branches"),
    [view, setView] = useState("Dashboard"),
    [query, search] = useState(""),
    [id, pick] = useState(0),
    [step, move] = useState(0);
  const manager = role !== "RM";
  const reviews=records.map(c=>savedReviews[c.id]??{...initial[0],date:c.date});
  const [editing,setEditing]=useState<number|null>(null),[name,setName]=useState(""),[rm,setRm]=useState("RM 01"),[office,setOffice]=useState("Lucknow");
  const [format,setFormat]=useState<"xlsx"|"pdf">("xlsx"),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState(""),[uploading,setUploading]=useState(false);
  const editClient=(c?:Client)=>{setEditing(c?.id??-1);setName(c?.name??"Demo Investor "+String(records.length+1).padStart(2,"0"));setRm(c?.rm??"RM 01");setOffice(c?.branch??"Lucknow")};
  const saveClient=()=>{
    if(!name.trim()||editing===null)return;
    if(editing===-1){
      const c={...clients[0],id:records.length,name:name.trim(),rm:manager?rm:"RM 01",branch:manager?office:"Lucknow"};
      setRecords(old=>[...old,c]);
    }else setRecords(old=>old.map(c=>c.id===editing?{...c,name:name.trim(),rm:manager?rm:c.rm,branch:manager?office:c.branch}:c));
    setEditing(null);
  };
  const getBytes=()=>Uint8Array.from(atob(sampleFiles[format]),c=>c.charCodeAt(0));
  const sampleDownload=()=>downloadFile(getBytes().buffer as ArrayBuffer,"V6-fictitious-valuation."+format,format==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const exportClients=()=>downloadCsv([["Fictional client","RM","Branch","Value (INR)","Review date","Status"],...list.map(c=>[c.name,c.rm,c.branch,c.value*100000,reviews[c.id].date,reviews[c.id].status])],"V6-sample-clients.csv");
  const exportHoldings=(c:Client)=>downloadCsv([["Scheme","Plan","Option","NAV date","Units","NAV","Sample value (INR)"],...schemes.map((s,i)=>[s.name,s.plan,s.option,s.day,c.holdings[i].units,s.nav,c.holdings[i].value])],"V6-sample-holdings-"+c.id+".csv");

  const list = records.filter((c) =>
    manager
      ? branch === "All branches" || branch === c.branch
      : c.rm === "RM 01",
  );
  const completed = list.filter((c) => reviews[c.id].status === "Final");
  const due = list.filter(
    (c) =>
      reviews[c.id].status !== "Final" && reviews[c.id].date <= "2026-12-30",
  );
  const nav = [
    "Dashboard",
    "Clients",
    "Upload statements",
    "Downloads",
    "Follow-ups",
    "Market data",
    ...(manager ? ["Research"] : []),
    ...(role === "Super Admin" ? ["Access"] : []),
  ];
  const go = (v: string) => {
    setView(v);
    search("");
    window.scrollTo(0, 0);
  };
  const open = (i: number, s: number) => {
    pick(i);
    move(s);
    go("Review");
  };
  const patch = (i: number, p: Partial<Review>) =>
    setReviews((old) => records.map((c, j) => j === i ? {...(old[j]??reviews[j]),...p} : old[j]??reviews[j]));
  const filtered = list
    .filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => reviews[a.id].date.localeCompare(reviews[b.id].date));
  const queue = (
    <Paper withBorder p="lg" miw={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={3}>{view==="Clients"?"Client list":"Review queue"}</Title>
          <TextInput
            placeholder="Find client"
            leftSection={<Search size={16} />}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </Group>
        <GridTable
          head={["Sample investor", "Statement value", "Holdings", "Review date", "Status", "Open", ...(view==="Clients"?["Actions"]:[])]}
          body={filtered.map((c) => {
            const r = reviews[c.id];
            return [
              <Box key={c.id}>
                <UnstyledButton aria-label={"Open portfolio for "+c.name} onClick={()=>open(c.id,1)} style={{color:"#245b98",fontWeight:600,textDecoration:"underline",textUnderlineOffset:3}}>{c.name}</UnstyledButton>
                {manager && (
                  <Text size="xs" c="dimmed">
                    {c.rm} · {c.branch}
                  </Text>
                )}
              </Box>,
              money(c.value),
              <Badge key="coverage" color="blue" variant="light">6 plans</Badge>,
              r.date,
              r.status,
              <Button
                key="open"
                size="xs"
                variant="light"
                onClick={() => open(c.id, 1)}
              >
                Open →
              </Button>,
              ...(view==="Clients"?[<Group key="actions" gap={4} wrap="nowrap"><Button size="xs" variant="light" leftSection={<Pencil size={13}/>} onClick={()=>editClient(c)}>Edit</Button><Button size="xs" variant="light" onClick={()=>{pick(c.id);setFile(null);setMessage("");go("Upload statements")}}>Upload</Button><Button size="xs" variant="light" onClick={()=>exportHoldings(c)}>CSV</Button></Group>]:[]),
            ];
          })}
        />
        {!filtered.length && <Text>No matching clients</Text>}
      </Stack>
    </Paper>
  );
  return (
    <Box bg="#f3f6fa" mih="100vh" pb="xl">
      <style>
        {
          "@media print{body:has(#report) *{visibility:hidden}#report,#report *{visibility:visible!important}#report{position:absolute;inset:0;background:white}#report table{font-size:11px}}"
        }
      </style>
      <Box bg="#102946" c="white" py="md">
        <Container size="xl">
          <Group justify="space-between">
            <Group gap="xs">
              <Avatar color="orange" variant="filled" radius="md">
                V6
              </Avatar>
              <Text fw={750} size="xl">
                Portfolio{" "}
                <Text span inherit c="orange.4">
                  360
                </Text>
              </Text>
            </Group>
            <Group gap={4}>
              {nav.map((n) => (
                <Button
                  key={n}
                  color="white"
                  c="white"
                  size="sm"
                  variant={view === n ? "light" : "subtle"}
                  onClick={() => go(n)}
                >
                  {n}
                </Button>
              ))}
            </Group>
            <NativeSelect
              aria-label="Sample role view"
              data={["RM", "Management", "Super Admin"]}
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setBranch("All branches");
                go("Dashboard");
              }}
            />
          </Group>
        </Container>
      </Box>
      <Container size="xl" py="xl">
        <Stack gap="lg">

          <Group justify="space-between">
            <Box>
              <Text size="sm" c="dimmed">
                V6 Arthgyan · Internal portfolio review
              </Text>
              <Title order={1} c="#142e4f">
                {view === "Dashboard"
                  ? manager
                    ? "Management overview"
                    : "RM review workspace"
                  : view}
              </Title>
              <Text size="xs" c="dimmed" mt={4}>Sample records only · NAV reference 29 Dec 2026 · Do not enter client information</Text>
            </Box>
            <Group>
              {manager && view !== "Review" && (
                <NativeSelect
                  aria-label="Branch"
                  data={["All branches", "Lucknow", "Gorakhpur"]}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                />
              )}
              {view !== "Review" && (
                <Button
                  color="orange.7"
                  leftSection={<Plus size={18} />}
                  disabled={!list.length}
                  onClick={() => {pick(list[0].id);setFile(null);setMessage("");go("Upload statements")}}
                >
                  New review
                </Button>
              )}
            </Group>
          </Group>
          {(view==="Dashboard"||view==="Clients")&&<Paper withBorder p="md"><Group>
            <Button color="orange.7" leftSection={<Plus size={18}/>} onClick={()=>editClient()}>Add client</Button>
            <Button variant="light" leftSection={<Users size={18}/>} onClick={()=>go("Clients")}>Manage clients</Button>
            <Button variant="light" leftSection={<Upload size={18}/>} disabled={!list.length} onClick={()=>{pick(list[0].id);setFile(null);setMessage("");go("Upload statements")}}>Upload statement</Button>
            <Button variant="light" leftSection={<Download size={18}/>} onClick={()=>go("Downloads")}>Download reports</Button>
          </Group></Paper>}
          <Modal opened={editing!==null} onClose={()=>setEditing(null)} title={editing===-1?"Add sample client":"Edit sample client"}>
            <Stack><Alert color="blue">Use fictional names only. Sample records stay in this browser.{editing===-1?" A training portfolio is assigned automatically.":""}</Alert>
            <TextInput label="Fictional client name" value={name} onChange={e=>setName(e.currentTarget.value)} maxLength={80}/>
            {manager&&<><NativeSelect label="Assigned RM" data={["RM 01","RM 02"]} value={rm} onChange={e=>setRm(e.currentTarget.value)}/><NativeSelect label="Branch" data={["Lucknow","Gorakhpur"]} value={office} onChange={e=>setOffice(e.currentTarget.value)}/></>}
            <Button disabled={!name.trim()} onClick={saveClient}>Save client</Button></Stack>
          </Modal>
          {view==="Upload statements"&&<Paper withBorder p="lg"><Stack>
            <Title order={3}>Statement upload</Title>
            <Alert color="blue">Training files only on this GitHub build. Actual Investwell Mint Excel/PDF and CAS PDF parsing requires the signed-in data service. Do not select real statements here.</Alert>
            <NativeSelect label="Fictional client" data={list.map(c=>({value:String(c.id),label:c.name}))} value={String(id)} onChange={e=>{pick(Number(e.currentTarget.value));setMessage("")}}/>
            <NativeSelect label="Sample file format" data={[{value:"xlsx",label:"Excel (.xlsx)"},{value:"pdf",label:"PDF (.pdf)"}]} value={format} onChange={e=>{setFormat(e.currentTarget.value as "xlsx"|"pdf");setFile(null);setMessage("")}}/>
            <Button variant="light" leftSection={<Download size={16}/>} onClick={sampleDownload}>Download training statement</Button>
            <FileInput label="Choose the downloaded training file" accept={format==="xlsx"?".xlsx":".pdf"} value={file} onChange={f=>{setFile(f);setMessage("")}} clearable/>
            {message&&<Alert color="red">{message}</Alert>}
            <Button loading={uploading} disabled={!file||!list.some(c=>c.id===id)} onClick={async()=>{
              if(!file)return;
              setUploading(true);
              try{const expected=getBytes();if(file.size!==expected.length)throw Error("Only the supplied training file is accepted.");
              const actual=new Uint8Array(await file.arrayBuffer());
              if(!actual.every((b,i)=>b===expected[i]))throw Error("Only the supplied training file is accepted.");
              setRecords(old=>old.map(c=>c.id===id?{...clients[0],id:c.id,name:c.name,rm:c.rm,branch:c.branch,date:c.date}:c));
              patch(id,{...initial[0],date:reviews[id].date,source:format==="xlsx"?sources[1]:sources[2],status:"Draft"});setFile(null);open(id,1);
              }catch(e){setMessage(e instanceof Error?e.message:"Unable to validate training file");}finally{setUploading(false);}
            }}>Validate training file & open review</Button>
          </Stack></Paper>}
          {view==="Downloads"&&<Paper withBorder p="lg"><Stack>
            <Title order={3}>Downloads</Title><Button variant="light" onClick={exportClients}>Download sample client list (CSV)</Button>
            <GridTable head={["Client","Holdings","Portfolio review"]} body={list.map(c=>[c.name,<Button key="csv" variant="light" size="xs" onClick={()=>exportHoldings(c)}>Download CSV</Button>,<Button key="report" variant="light" size="xs" onClick={()=>open(c.id,5)}>Open report / save PDF</Button>])}/>
          </Stack></Paper>}
          {view === "Dashboard" && (
            <>
              <SimpleGrid cols={{ base: 2, md: 4 }}>
                {[Wallet, Users, CheckCircle, CalendarDays].map((Icon, i) => (
                  <Paper
                    key={i}
                    p="lg"
                    bg={i ? "white" : "#153960"}
                    c={i ? "#153960" : "white"}
                    withBorder
                  >
                    <Group justify="space-between">
                      <Text size="sm">
                        {
                          [
                            "Portfolio value",
                            "Clients",
                            "Finalised",
                            "Due or overdue",
                          ][i]
                        }
                      </Text>
                      <Icon size={19} />
                    </Group>
                    <Title mt="xs" order={2}>
                      {
                        [
                          money(list.reduce((a, c) => a + c.value, 0)),
                          list.length,
                          completed.length,
                          due.length,
                        ][i]
                      }
                    </Title>
                  </Paper>
                ))}
              </SimpleGrid>
              <Box style={{ display: "grid", gap: 20 }} className="overview">
                <style>
                  {
                    "@media(min-width:1050px){.overview{grid-template-columns:minmax(0,2.4fr) 1fr}}"
                  }
                </style>
                {queue}
                <Paper withBorder p="lg">
                  <Title order={3}>Review progress</Title>
                  <Breakdown
                    title={list.length + " clients"}
                    labels={["Completed", "Draft", "Due"]}
                    values={[
                      list.filter((c) => reviews[c.id].status === "Final").length,
                      list.filter((c) => reviews[c.id].status === "Draft").length,
                      list.filter((c) => reviews[c.id].status === "Due").length,
                    ]}
                  />
                </Paper>
              </Box>
              {manager && (
                <Paper p="lg" withBorder>
                  <Title order={3}>RM progress</Title>
                  <GridTable
                    head={["RM", "Clients", "Completed", "Due or overdue"]}
                    body={Array.from(new Set(list.map((c) => c.rm))).map(
                      (name) => [
                        name,
                        ...[list, completed, due].map(
                          (arr) => arr.filter((c) => c.rm === name).length,
                        ),
                      ],
                    )}
                  />
                </Paper>
              )}
            </>
          )}
          {view === "Clients" && queue}
          {view === "Review" && (
            <>
              <NativeSelect
                label="Sample client"
                value={id}
                data={list.map((c) => ({ value: String(c.id), label: c.name }))}
                onChange={(e) => open(Number(e.target.value), 0)}
              />
              <ReviewPanel
                client={records[id]}
                step={step}
                move={move}
                review={reviews[id]}
                update={(p) => patch(id, p)}
                finish={() => {
                  patch(id, {
                    status: "Final",
                    date: "2027-03-30",
                    done: false,
                  });
                  go("Follow-ups");
                }}
              />
            </>
          )}
          {view === "Follow-ups" && (
            <Paper p="lg" withBorder>
              <Stack>
                {!completed.length && (
                  <Text>Finalise a review to schedule the next meeting.</Text>
                )}
                {completed.map((c) => (
                  <Group key={c.id} justify="space-between">
                    <Button variant="subtle" onClick={() => open(c.id, 5)}>
                      {c.name}
                    </Button>
                    <TextInput
                      label="Next review"
                      type="date"
                      value={reviews[c.id].date}
                      onChange={(e) => patch(c.id, { date: e.target.value })}
                    />
                    <Checkbox
                      label="Action completed"
                      checked={reviews[c.id].done}
                      onChange={(e) => patch(c.id, { done: e.target.checked })}
                    />
                  </Group>
                ))}
              </Stack>
            </Paper>
          )}
          {view === "Market data" && (
            <Stack>
              <SimpleGrid cols={{base:1,sm:3}}>
                {["MF NAV reference","SIF NAV reference","Market-data coverage"].map((t,i)=><Paper key={t} withBorder p="lg"><Text size="sm" c="dimmed">{t}</Text><Title order={3} mt={4}>{i===2?"6 plan records":asOf}</Title><Text size="xs" c="dimmed">{i===2?"Verified sample selection":"Pinned AMFI reference for demo"}</Text></Paper>)}
              </SimpleGrid>
              <Paper withBorder p="lg"><Stack><Group justify="space-between"><Title order={3}>AMFI scheme master</Title><Badge color="teal" variant="light">Verified reference</Badge></Group>
               <Text size="sm" c="dimmed">Official NAV snapshot, not a live feed. Live refresh and historical imports require the connected data service and employee sign-in.</Text>
               <GridTable head={["Scheme","AMC / strategy provider","Plan","Option","AMFI code","ISIN","NAV (₹)","NAV date"]} body={schemes.map(s=>[s.name,s.amc,s.plan,s.option,s.code,s.isin,Number(s.nav).toLocaleString("en-IN",{maximumFractionDigits:4}),s.day])}/>
               <Group><Button component="a" href="https://www.amfiindia.com/net-asset-value/nav-download" target="_blank" rel="noreferrer" variant="light">AMFI MF data</Button><Button component="a" href="https://www.amfiindia.com/sif/latest-nav/nav-download" target="_blank" rel="noreferrer" variant="light">AMFI SIF data</Button></Group>
              </Stack></Paper>
              <Paper withBorder p="lg"><Title order={4}>Development coverage</Title><GridTable head={["Module","Availability"]} body={[["M04 · CAS / Mint Excel / Mint PDF","Validated parser"],["M05 · NAV master / historical batches","Implemented · data service required"],["M06 · Holdings / valuation / cash flow","Implemented · data service required"],["M07 · Benchmark and risk analytics","Implemented · history required"],["M08 · Overlap and SIF exposures","Implemented · disclosures required"],["M09 · Health score","Implemented · approved policy and inputs required"]]}/></Paper>
            </Stack>
          )}
          {view === "Research" && (
            <Paper p="lg" withBorder>
              <Stack>
                <Title order={3}>Scheme research workspace</Title><Text size="sm" c="dimmed">Example classifications for UI testing only. No scheme has been approved by V6 management here.</Text>
                {funds.map((f, i) => (
                  <Group key={f} justify="space-between">
                    {f}
                    <NativeSelect
                      aria-label={f}
                      data={["Not reviewed", "Approved", "Watchlist", "Restricted"]}
                      value={ratings[i]}
                      onChange={(e) =>
                        setRatings(
                          ratings.map((r, j) => (i === j ? e.target.value : r)),
                        )
                      }
                    />
                  </Group>
                ))}
              </Stack>
            </Paper>
          )}
          {view === "Access" && (
            <Paper p="lg">
              <Text>Sample staff access · Employee sign-in is not connected</Text>
              <GridTable
                head={["Employee", "Role", "Scope"]}
                body={[
                  ["RM 01", "RM", "Assigned clients"],
                  ["RM 02", "RM", "Assigned clients"],
                  ["Demo Manager", "Management", "All clients"],
                  ["Demo Admin", "Super Admin", "System settings"],
                ]}
              />
            </Paper>
          )}
          <Text ta="center" size="xs" c="dimmed">
            V6 Arthgyan LLP · AMFI reference snapshot · Synthetic investor records · Sample edits stay in your browser
          </Text>
        </Stack>
      </Container>
    </Box>
  );
}
