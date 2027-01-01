"use client";
import { useEffect, useState } from "react";
import Internal from "./internal/page";
import ConnectedWorkspace from "./ConnectedWorkspace";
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
import SchemeMaster from "./SchemeMaster";
import {defaultPreferences,freshWorkspace,replaceStatement,visit,type Preferences,type Stage} from "./workspace";
const stepStages:Stage[]=["Statement","Overview","Holdings","Valuation & SIP","Rebalance model","Report","Performance & risk","Overlap & exposure","Health score","Analysis selection","Alternatives","Follow-up"];
type Client=typeof clients[number];

// One application entry point: production opens the signed-in employee
// workspace; the static review build uses only clearly labelled sample data.
export default function Workspace() {
  const [origin,setOrigin]=useState("");
  const portal=process.env.NEXT_PUBLIC_V6_ACCESS_PORTAL;
  useEffect(()=>{const current=window.location.origin;setOrigin(current);if(portal&&current!==new URL(portal).origin)window.location.replace(new URL(portal).origin+"/");},[portal]);
  if(portal){if(origin===new URL(portal).origin)return <ConnectedWorkspace/>;return <Container py="xl"><Title order={2}>V6 Portfolio 360</Title><Text mt="sm">Opening your secure employee workspace…</Text><Button component="a" href={new URL(portal).origin+"/"} mt="md">Continue to sign in</Button></Container>}
  return process.env.NEXT_PUBLIC_V6_SAMPLE_MODE === "true" ? <SampleWorkspace/> : <Internal/>;
}
function SampleWorkspace() {
  const accessPortal = process.env.NEXT_PUBLIC_V6_ACCESS_PORTAL;
  const [isProtected, setIsProtected] = useState<boolean | null>(null);
  const [staffProfile, setStaffProfile] = useState<{ email: string; role: "Admin" | "Employee"; permissions: string[] } | null>(null);
  useEffect(() => {
    const protectedOrigin = !!accessPortal && window.location.origin === new URL(accessPortal).origin;
    setIsProtected(protectedOrigin);
    if (!protectedOrigin) return;
    let live = true;
    fetch("/api/me", { credentials: "same-origin", cache: "no-store" })
      .then(response => {
        if (!response.ok) throw new Error("Sign-in required");
        return response.json();
      })
      .then(profile => { if (live) {
        setStaffProfile(profile);
        if (!profile.permissions.includes("view")) setView(profile.permissions.includes("research") ? "Research" : "Access");
      } })
      .catch(() => { if (live) window.location.replace("/login"); });
    return () => { live = false; };
  }, [accessPortal]);
  useEffect(() => {
    if (!accessPortal || window.location.origin !== new URL(accessPortal).origin) return;
    let lastActivity = Date.now();
    const markActivity = () => { lastActivity = Date.now(); };
    const events = ["pointerdown", "keydown", "input", "scroll"] as const;
    events.forEach(event => window.addEventListener(event, markActivity, { passive: true }));
    const timer = window.setInterval(async () => {
      if (Date.now() - lastActivity >= 30 * 60 * 1000) {
        try { await fetch("/api/logout", {method:"POST",credentials:"same-origin",headers:{"X-V6-Request":"1"}}); } finally { window.location.replace("/login"); }
        return;
      }
      try {
        const active = Date.now() - lastActivity < 90 * 1000;
        const response = await fetch(active ? "/api/heartbeat" : "/api/me", {
          method: active ? "POST" : "GET",
          credentials: "same-origin", cache:"no-store", headers: {"X-V6-Request":"1"},
        });
        if (!response.ok) window.location.replace("/login");
      } catch { window.location.replace("/login"); }
    }, 60 * 1000);
    return () => {
      window.clearInterval(timer);
      events.forEach(event => window.removeEventListener(event, markActivity));
    };
  }, [accessPortal]);
  const [records,setRecords]=useLocalStorage<Client[]>({key:"v6-demo-clients-m10",defaultValue:clients});
  const [savedReviews, setReviews] = useLocalStorage({
    key: "v6-demo-reviews-m06",
    defaultValue: initial,
  });
  const [ratings, setRatings] = useLocalStorage<string[]>({
    key: "v6-demo-ratings-m06",
    defaultValue: funds.map(() => "Not reviewed"),
  });
  const [view, setView] = useState("Dashboard"),

    [query, search] = useState(""),
    [id, pick] = useState(0);
  const [prefs,setPrefs]=useLocalStorage<Preferences>({key:"v6-m01-preferences",defaultValue:defaultPreferences});
  const manager = isProtected === false || staffProfile?.role === "Admin";
  const canPreview = (right: string) => manager || staffProfile?.permissions.includes(right) === true;
  const reviewAllowed = canPreview("review");
  const navigationRight: Record<string,string> = {"Dashboard":"view","Clients":"view","Review":"view","Upload statements":"upload","Downloads":"download","Follow-ups":"review","Market data":"research","Research":"research"};
  const canNavigate = (v:string) => v === "Access" || (!!navigationRight[v] && canPreview(navigationRight[v]));
  const reviews=records.map(c=>{const old=savedReviews[c.id]??{...initial[0],date:c.date,parts:prefs.defaults.report_sections,workspace:freshWorkspace(prefs.defaults)}; return {...old,workspace:old.workspace??{...freshWorkspace(prefs.defaults),report_sections:old.parts}}});
  const step=Math.max(0,stepStages.indexOf(reviews[id]?.workspace.stage??"Overview"));
  const [editing,setEditing]=useState<number|null>(null),[name,setName]=useState("");
  const [format,setFormat]=useState<"xlsx"|"pdf">("xlsx"),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState(""),[uploading,setUploading]=useState(false);
  const editClient=(c?:Client)=>{if(!canPreview("edit"))return;setEditing(c?.id??-1);setName(c?.name??"Demo Investor "+String(records.length+1).padStart(2,"0"))};
  const saveClient=()=>{
    if(!canPreview("edit")||!name.trim()||editing===null)return;
    if(editing===-1){
      const c={...clients[0],id:records.length,name:name.trim()};
      setRecords(old=>[...old,c]);
    }else setRecords(old=>old.map(c=>c.id===editing?{...c,name:name.trim()}:c));
    setEditing(null);
  };
  const getBytes=()=>Uint8Array.from(atob(sampleFiles[format]),c=>c.charCodeAt(0));
  const sampleDownload=()=>downloadFile(getBytes().buffer as ArrayBuffer,"V6-fictitious-valuation."+format,format==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const exportClients=()=>canPreview("download") && downloadCsv([["Fictional client","Value (INR)","Review date","Status"],...list.map(c=>[c.name,c.value*100000,reviews[c.id].date,reviews[c.id].status])],"V6-sample-clients.csv");
  const exportHoldings=(c:Client)=>canPreview("download") && downloadCsv([["Scheme","Plan","Option","NAV date","Units","NAV","Sample value (INR)"],...schemes.map((s,i)=>[s.name,s.plan,s.option,s.day,c.holdings[i].units,s.nav,c.holdings[i].value])],"V6-sample-holdings-"+c.id+".csv");

  const list = records;

  const completed = list.filter((c) => reviews[c.id].status === "Final");
  const due = list.filter(
    (c) =>
      reviews[c.id].status !== "Final" && reviews[c.id].date <= "2026-12-30",
  );
  const nav = [
    ...(canPreview("view") ? ["Dashboard","Clients"] : []),
    ...(canPreview("upload") ? ["Upload statements"] : []),
    ...(canPreview("download") ? ["Downloads"] : []),
    ...(canPreview("review") ? ["Follow-ups"] : []),
    ...(canPreview("research") ? ["Market data", "Research"] : []),
    "Access",
  ];
  const go = (v: string) => {
    if(!canNavigate(v))return;
    setView(v);
    search("");
    window.scrollTo(0, 0);
  };
  const open = (i: number, s?: number) => {
    if(!canPreview("view"))return;
    pick(i);
    if(s!==undefined&&reviewAllowed&&reviews[i].status!=="Final")patch(i,{workspace:visit(reviews[i].workspace,stepStages[s])});
    else if(s!==undefined) setFinalStage(stepStages[s]);
    else setFinalStage(reviews[i].workspace.stage);
    go("Review");
  };
  const [finalStage,setFinalStage]=useState<Stage>("Overview");
  const move=(s:number)=>{if(!reviewAllowed||reviews[id].status==="Final")setFinalStage(stepStages[s]);else patch(id,{workspace:visit(reviews[id].workspace,stepStages[s])})};
  const patch = (i: number, p: Partial<Review>, right="review") =>
    canPreview(right) && setReviews((old) => records.map((c, j) => j === i ? {...(old[j]??reviews[j]),...p} : old[j]??reviews[j]));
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
                <UnstyledButton aria-label={"Open portfolio for "+c.name} onClick={()=>open(c.id)} style={{color:"#245b98",fontWeight:600,textDecoration:"underline",textUnderlineOffset:3}}>{c.name}</UnstyledButton>

              </Box>,
              money(c.value),
              <Badge key="coverage" color="blue" variant="light">6 plans</Badge>,
              r.date,
              r.status,
              <Button
                key="open"
                size="xs"
                variant="light"
                onClick={() => open(c.id)}
              >
                {r.status==="Draft"?"Resume →":"Open →"}
              </Button>,
              ...(view==="Clients"?[<Group key="actions" gap={4} wrap="nowrap">{canPreview("edit")&&<Button size="xs" variant="light" leftSection={<Pencil size={13}/>} onClick={()=>editClient(c)}>Edit</Button>}{canPreview("upload")&&<Button size="xs" variant="light" onClick={()=>{pick(c.id);setFile(null);setMessage("");go("Upload statements")}}>Upload</Button>}{canPreview("download")&&<Button size="xs" variant="light" onClick={()=>exportHoldings(c)}>CSV</Button>}</Group>]:[]),
            ];
          })}
        />
        {!filtered.length && <Text>No matching clients</Text>}
      </Stack>
    </Paper>
  );
  if (isProtected === null || (isProtected && !staffProfile)) return <Container py="xl"><Text>Checking workspace access…</Text></Container>;
  if (!canNavigate(view)) return <Container py="xl"><Text>Portfolio access not granted.</Text><Button component="a" href={accessPortal || "/"}>Account access</Button></Container>;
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
            {accessPortal ? (
              <>
                {staffProfile && <Text size="xs" c="white">{staffProfile.role === "Admin" ? "Super Admin" : "Employee"} · {staffProfile.email}</Text>}
                <Button component="a" href={accessPortal} color="orange.5" variant="light" size="sm">
                  Staff access &amp; sign out
                </Button>
              </>
            ) : <Text>Sample admin view</Text>}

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
                  ? "Portfolio overview"

                  : view}
              </Title>
              <Text size="xs" c="dimmed" mt={4}>Fictional-data preview only · NAV reference 29 Dec 2026 · No real client uploads · Portfolio actions follow your assigned permissions.</Text>
            </Box>
            <Group>

              {view !== "Review" && canPreview("review") && (
                <Button
                  color="orange.7"
                  leftSection={<Plus size={18} />}
                  disabled={!list.length}
                  onClick={() => {if(canPreview("upload")){pick(list[0].id);setFile(null);setMessage("");go("Upload statements")}else open(list[0].id)}}
                >
                  New review
                </Button>
              )}
            </Group>
          </Group>
          {(view==="Dashboard"||view==="Clients")&&<Paper withBorder p="md"><Group>
            {canPreview("edit") && <Button color="orange.7" leftSection={<Plus size={18}/>} onClick={()=>editClient()}>Add client</Button>}
            <Button variant="light" leftSection={<Users size={18}/>} onClick={()=>go("Clients")}>Manage clients</Button>
            {canPreview("upload")&&<Button variant="light" leftSection={<Upload size={18}/>} disabled={!list.length} onClick={()=>{pick(list[0].id);setFile(null);setMessage("");go("Upload statements")}}>Upload statement</Button>}
            {canPreview("download")&&<Button variant="light" leftSection={<Download size={18}/>} onClick={()=>go("Downloads")}>Download reports</Button>}
          </Group></Paper>}
          <Modal opened={editing!==null} onClose={()=>setEditing(null)} title={editing===-1?"Add sample client":"Edit sample client"}>
            <Stack><Alert color="blue">Use fictional names only. Sample records stay in this browser.{editing===-1?" A training portfolio is assigned automatically.":""}</Alert>
            <TextInput label="Fictional client name" value={name} onChange={e=>setName(e.currentTarget.value)} maxLength={80}/>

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
              if(!file||!canPreview("upload"))return;
              setUploading(true);
              try{const expected=getBytes();if(file.size!==expected.length)throw Error("Only the supplied training file is accepted.");
              const actual=new Uint8Array(await file.arrayBuffer());
              if(!actual.every((b,i)=>b===expected[i]))throw Error("Only the supplied training file is accepted.");
              setRecords(old=>old.map(c=>c.id===id?{...clients[0],id:c.id,name:c.name,date:c.date}:c));
              patch(id,{...initial[0],date:reviews[id].date,source:format==="xlsx"?sources[1]:sources[2],status:"Draft",parts:reviews[id].workspace.report_sections,workspace:replaceStatement(reviews[id].workspace)},"upload");setFile(null);pick(id);go("Review");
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

            </>
          )}
          {view === "Clients" && queue}
          {view === "Review" && (
            <>
              <NativeSelect
                label="Sample client"
                value={id}
                data={list.map((c) => ({ value: String(c.id), label: c.name }))}
                onChange={(e) => open(Number(e.target.value))}
              />
              <ReviewPanel
                client={records[id]}
                step={!reviewAllowed||reviews[id].status==="Final"?Math.max(0,stepStages.indexOf(finalStage)):step}
                move={move}
                prefs={prefs}
                manager={manager}
                readOnly={!reviewAllowed}
                canUpload={canPreview("upload")}
                canDownload={canPreview("download")}
                saveTemplate={t=>reviewAllowed&&setPrefs(old=>({...old,templates:[...old.templates.filter(x=>x.name!==t.name),t]}))}
                removeTemplate={name=>reviewAllowed&&setPrefs(old=>({...old,templates:old.templates.filter(x=>x.name!==name)}))}
                setDefaults={t=>manager&&setPrefs(old=>({...old,defaults:{analysis:t.analysis,report_sections:t.report_sections}}))}
                chooseUpload={()=>{if(!canPreview("upload"))return;setFile(null);setMessage("");go("Upload statements")}}
                review={reviews[id]}
                update={(p) => patch(id, p)}
                finish={() => {
                  if(!reviewAllowed)return;
                  patch(id, {
                    status: "Final",
                    date: reviews[id].date,
                    done: false,
                  });
                  setFinalStage("Follow-up");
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
          {view === "Market data" && <SchemeMaster preview/>}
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
                      disabled={!canPreview("rate")}
                      onChange={(e) =>
                        canPreview("rate") && setRatings(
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
            <Paper p="lg" withBorder>
              {accessPortal ? (
                <Stack gap="sm">
                  <Title order={3}>Employee access</Title>
                  <Text size="sm">Google Workspace accounts, approvals, permissions, session controls and audit logs are managed in the secure access portal.</Text>
                  <Text size="xs" c="dimmed">This dashboard contains fictional portfolio data. The live portfolio backend is not connected.</Text>
                  <Group><Button component="a" href={accessPortal} color="orange.7">Open staff administration</Button></Group>
                </Stack>
              ) : (
                <Stack gap="sm">
                  <Text>Training-only permissions example. Google sign-in is not connected to this public demo.</Text>
                  <GridTable
                    head={["Employee", "Role", "Scope"]}
                    body={[
                      ["Sample employee", "Employee", "Individual permissions"],
                      ["Demo Admin", "Sample admin", "No production privileges"],
                    ]}
                  />
                </Stack>
              )}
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

