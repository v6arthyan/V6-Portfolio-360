"use client";
import { useState, useRef, useEffect } from "react";
import Script from "next/script";
import {
  Container,
  Stack,
  SimpleGrid,
  Title,
  Text,
  Button,
  TextInput,
  Paper,
  Group,
  NativeSelect,
  Textarea,
  Alert,
  Table,
} from "@mantine/core";
const audience = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
type Investor = {
  id: string;
  name: string;
  pan: string;
  rm: string;
  total: string | null;
  next_review: string | null;
};
type Action = { task: string; status: string };
type NavBatch = {id:number;kind:"MF"|"SIF";received:string;min_date:string;max_date:string;rows:number;origin:string};
type MarketResult = {batches:number[];target:string;holding_date:string;matched:number;total_positions:number;notice:string;positions:{index:number;scheme:string;status:string;name?:string;plan?:string;option?:string;nav?:string|null;nav_date?:string;indicative_value?:string|null}[]};
type Report = {
  id: string;
  as_of: string;
  total: string;
  profile: string | null;
  version: number;
  status: string;
  notes: string;
  actions: Action[];
  next_review?: string;
  purchase_value?: string;
  dividend?: string;
  gain?: string;
  warnings?: string[];
  reported_lifetime_xirr_pct?: string;
  market?: MarketResult;
  positions: {
    scheme: string;
    plan: string;
    option: string;
    value: string;
    purchase_value?: string;
    reported_cagr_pct?: string | null;
    category?: string;
    xirr_pct: number | null;
  }[];
};
type Identity = {
  initialize: (options: {
    client_id: string;
    callback: (r: { credential: string }) => void;
  }) => void;
  renderButton: (element: HTMLElement, options: object) => void;
};
export default function Internal() {
  const [token, login] = useState(""),
    [error, notify] = useState(""),
    [ready, setReady] = useState(false);
  const [list, setList] = useState<Investor[]>([]),
    [id, select] = useState(""),
    [history, setHistory] = useState<
      { id: string; status: string; created: string }[]
    >([]),
    [report, show] = useState<Report | null>(null);
  const [sourceType,setSourceType] = useState("CAS");
  const [navSources,setNavSources]=useState<NavBatch[]>([]);
  const [allBatches,setAllBatches]=useState<NavBatch[]>([]);
  const [refreshAllowed,setRefreshAllowed]=useState(false);
  const [mfBatch,setMfBatch]=useState("");
  const [sifBatch,setSifBatch]=useState("");
  const [navTarget,setNavTarget]=useState("");
  const [resolveIndex,setResolveIndex]=useState("");
  const [resolveBatch,setResolveBatch]=useState("");
  const [resolveQuery,setResolveQuery]=useState("");
  const [resolveChoices,setResolveChoices]=useState<{code:string;name:string;plan:string;option:string;isin:string|null}[]>([]);
  const [resolveCode,setResolveCode]=useState("");
  const [resolveReason,setResolveReason]=useState("");
  const button = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ready || !button.current || !audience || token) return;
    const google = (
      window as unknown as { google: { accounts: { id: Identity } } }
    ).google.accounts.id;
    google.initialize({
      client_id: audience,
      callback: (r) => login(r.credential),
    });
    google.renderButton(button.current, { theme: "outline" });
  }, [ready, token]);
  async function request(path: string, body?: object, method = "POST") {
    const headers = new Headers({ Authorization: "Bearer " + token });
    if (body && !(body instanceof FormData))
      headers.set("Content-Type", "application/json");
    const res = await fetch("/api/" + path, {
      method: body ? method : "GET",
      headers,
      body: body instanceof FormData ? body : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
    });
    if (!res.ok) throw Error((await res.json()).detail || "Request failed");
    return res.json();
  }
  const [busy,setBusy]=useState(false);
  async function run(fn: () => Promise<void>) {
    notify("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Request failed");
    } finally { setBusy(false);
    }
  }
  async function load(cid: string) {
    select(cid);
    setNavTarget("");
    setResolveIndex("");setResolveChoices([]);setResolveCode("");
    show(null);
    setHistory([]);
    if (cid) setHistory(await request("clients/" + cid + "/history"));
  }
  async function refresh() {
    setList((await request("dashboard")).clients);
    await refreshNav();
  }
  async function refreshNav(){
    const status=await request("market/status");
    setNavSources(status.sources);setRefreshAllowed(status.can_refresh);
    setAllBatches(await request("market/batches"));
    setMfBatch(String(status.sources.find((s:NavBatch)=>s.kind==="MF")?.id??""));
    setSifBatch(String(status.sources.find((s:NavBatch)=>s.kind==="SIF")?.id??""));
  }
  useEffect(() => {
    if (token) void run(refresh);
  }, [token]);
  if (!audience)
    return (
      <Container py="xl">Internal access is disabled on this build.</Container>
    );
  return (
    <Container inert={busy} py="xl">
      <Stack>
        <Group justify="space-between">
          <Title>V6 Portfolio 360</Title>
          {token && (
            <Button onClick={() => location.reload()}>End session</Button>
          )}
        </Group>
        {error && <Alert color="red">{error}</Alert>}
        {!token ? (
          <>
            <Script
              src="https://accounts.google.com/gsi/client"
              onReady={() => setReady(true)}
            />
            <div ref={button} />
          </>
        ) : (
          <>
            <Paper p="lg" withBorder>
              <Stack gap="sm">
                <Title order={3}>AMFI market data</Title>
                {navSources.length===0&&<Text c="dimmed">No validated NAV data yet.</Text>}
                {navSources.map(b=><Text key={b.id}>{b.kind} · {b.rows.toLocaleString("en-IN")} records · Latest NAV {b.max_date} · Refreshed {new Date(b.received).toLocaleString("en-IN")}</Text>)}
                {refreshAllowed&&<><Group>{(["MF","SIF"] as const).map(kind=><Button variant="light" key={kind} onClick={()=>run(async()=>{await request("market/refresh?kind="+kind,{});await refreshNav()})}>Refresh {kind} NAVs</Button>)}</Group>
                <details><summary>Import historical AMFI NAV text</summary>
                  <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);void run(async()=>{await request("market/history?kind="+data.get("kind"),data);form.reset();await refreshNav()})}}>
                    <NativeSelect name="kind" label="Product" data={["MF","SIF"]}/><input name="file" type="file" accept=".txt" required/><Button type="submit">Import history</Button>
                  </form>
                </details></>}
              </Stack>
            </Paper>
            <Paper p="lg" withBorder>
              <details>
                <summary>Add investor</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    void run(async () => {
                      const c = await request(
                        "clients",
                        Object.fromEntries(new FormData(form)),
                      );
                      form.reset();
                      await refresh();
                      await load(c.id);
                    });
                  }}
                >
                  <TextInput required name="name" label="Name" />
                  <TextInput
                    required
                    name="pan"
                    label="PAN"
                    autoComplete="off"
                  />
                  <TextInput
                    required
                    name="rm"
                    label="Assigned RM email"
                    type="email"
                  />
                  <Button mt="sm" type="submit">
                    Create
                  </Button>
                </form>
              </details>
            </Paper>
            <NativeSelect
              label="Investor"
              value={id}
              onChange={(e) => {
                const cid = e.target.value;
                void run(() => load(cid));
              }}
              data={[
                { label: "Select investor", value: "" },
                ...list.map((c) => ({
                  label:
                    c.name +
                    " · " +
                    c.pan +
                    " · " +
                    (c.next_review || "No follow-up"),
                  value: c.id,
                })),
              ]}
            />
            {id && (
              <Paper withBorder p="lg" key={id}>
                <Stack>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const data = new FormData(form);
                      const source = data.get("source");
                      form.reset();
                      void run(async () => {
                        const r = await request(
                          "clients/" + id + "/imports?source=" + source,
                          data,
                        );
                        await refresh();
                        await load(id);
                        show({ ...r, status: "draft" });
                      });
                    }}
                  >
                    <Stack>
                      <NativeSelect
                        name="source"
                        label="Import statement"
                        value={sourceType}
                        onChange={e=>setSourceType(e.currentTarget.value)}
                        data={[{value:"CAS",label:"CAMS / KFintech CAS PDF"},{value:"Mint",label:"Investwell Mint Portfolio Valuation (Excel / PDF)"}]}
                      />
                      <input
                        required
                        type="file"
                        name="file"
                        accept={sourceType==="CAS"?".pdf":".xlsx,.csv,.pdf"}
                        key={sourceType}
                      />
                      <TextInput
                        type="password"
                        autoComplete="off"
                        name="password"
                        label="PDF password if required"
                      />
                      <Button type="submit">Validate and import</Button>
                    </Stack>
                  </form>
                  <Group>
                    {history.map((r) => (
                      <Button
                        variant="light"
                        key={r.id}
                        onClick={() =>
                          run(async () =>
                            show(await request("reviews/" + r.id)),
                          )
                        }
                      >
                        {r.created} · {r.status}
                      </Button>
                    ))}
                  </Group>
                </Stack>
              </Paper>
            )}
            {report && (
              <Paper withBorder p="lg">
                <Stack>
                  <Title order={2}>
                    ₹{report.total} · {report.as_of}
                  </Title>
                  <Text>
                    Mint risk profile · {report.profile || "Unavailable"}
                  </Text>
                  {report.purchase_value!==undefined&&<Text>Purchase value ₹{report.purchase_value} · Gain ₹{report.gain} · Dividend ₹{report.dividend}</Text>}
                  {report.reported_lifetime_xirr_pct!==undefined&&<Text>Lifetime XIRR (reported by Investwell Mint) {report.reported_lifetime_xirr_pct}%</Text>}
                  {report.warnings?.map(w=><Alert key={w} color="yellow">{w}</Alert>)}
                  <Table.ScrollContainer minWidth={500}>
                    <Table
                      data={{
                        head: ["Holding", "Plan", "Value (₹)", ...(report.purchase_value!==undefined?["Purchase value (₹)","Reported CAGR"]:["XIRR"])],
                        body: report.positions.map((p) => [
                          p.scheme,
                          p.plan + " " + p.option,
                          p.value,
                          ...(report.purchase_value!==undefined?[p.purchase_value??"Unavailable",p.reported_cagr_pct!=null?p.reported_cagr_pct+"%":"Unavailable"]:[p.xirr_pct === null ? "Unavailable" : p.xirr_pct + "%"]),
                        ]),
                      }}
                    />
                  </Table.ScrollContainer>
                  {report.status==="draft"&&<Paper p="md" withBorder><Stack gap="sm">
                    <Title order={4}>Match holdings to scheme master</Title>
                    <SimpleGrid cols={{base:1,sm:3}}>
                      <NativeSelect label="Mutual fund batch" value={mfBatch} onChange={e=>setMfBatch(e.target.value)} data={[{label:"None",value:""},...allBatches.filter(b=>b.kind==="MF").map(b=>({label:"#"+b.id+" · "+b.min_date+" – "+b.max_date,value:String(b.id)}))]}/>
                      <NativeSelect label="SIF batch" value={sifBatch} onChange={e=>setSifBatch(e.target.value)} data={[{label:"None",value:""},...allBatches.filter(b=>b.kind==="SIF").map(b=>({label:"#"+b.id+" · "+b.min_date+" – "+b.max_date,value:String(b.id)}))]}/>
                      <TextInput label="NAV as of" type="date" min={report.as_of} value={navTarget||report.as_of} onChange={e=>setNavTarget(e.target.value)}/>
                    </SimpleGrid>
                    <Button disabled={!mfBatch&&!sifBatch} onClick={()=>run(async()=>{const r=await request("reviews/"+report.id+"/market",{version:report.version,target:navTarget||report.as_of,batches:[mfBatch,sifBatch].filter(Boolean).map(Number)});show({...report,market:r.market,version:r.version});})}>Match and validate</Button>
                  </Stack></Paper>}
                  {report.market&&<Paper p="md" withBorder><Stack gap="sm">
                    <Title order={4}>NAV coverage · {report.market.matched}/{report.market.total_positions}</Title>
                    <Text size="sm">NAV date requested {report.market.target} · holdings as of {report.market.holding_date}</Text>
                    <Text size="sm" c="dimmed">{report.market.notice}</Text>
                    <Table.ScrollContainer minWidth={680}><Table data={{head:["Holding","Match status","AMFI plan / option","NAV (₹)","NAV date","Indicative value (₹)"],body:report.market.positions.map(p=>[p.scheme,p.status,p.name?(p.plan+" / "+p.option):"Review required",p.nav??"Unavailable",p.nav_date??"—",p.indicative_value??"Unavailable"])}}/></Table.ScrollContainer>
                    {refreshAllowed&&report.status==="draft"&&report.market.positions.some(p=>["unmatched","ambiguous"].includes(p.status))&&<details>
                      <summary>Resolve unmatched holding (management)</summary>
                      <Stack gap="xs" mt="sm">
                        <NativeSelect label="Holding" value={resolveIndex} onChange={e=>setResolveIndex(e.target.value)} data={[{label:"Select",value:""},...report.market.positions.filter(p=>["unmatched","ambiguous"].includes(p.status)).map(p=>({label:p.scheme,value:String(p.index)}))]}/>
                        <NativeSelect label="Selected data batch" value={resolveBatch} onChange={e=>{setResolveBatch(e.target.value);setResolveChoices([]);setResolveCode("")}} data={[{label:"Select",value:""},...report.market.batches.map(b=>({label:"#"+b,value:String(b)}))]}/>
                        <TextInput label="Search scheme name, ISIN or AMFI code" value={resolveQuery} onChange={e=>{setResolveQuery(e.target.value);setResolveChoices([]);setResolveCode("")}}/>
                        <Button variant="light" disabled={!resolveBatch||resolveQuery.trim().length<2} onClick={()=>run(async()=>{setResolveChoices(await request("market/search?"+new URLSearchParams({batch:resolveBatch,q:resolveQuery})));setResolveCode("")})}>Search scheme master</Button>
                        <NativeSelect label="Confirm plan and option" value={resolveCode} onChange={e=>setResolveCode(e.target.value)} data={[{label:"Select",value:""},...resolveChoices.map(q=>({label:q.name+" · "+q.plan+" · "+q.option+" · "+(q.isin??q.code),value:q.code}))]}/>
                        <Textarea label="Evidence / reason for matching" value={resolveReason} onChange={e=>setResolveReason(e.target.value)}/>
                        <Button disabled={resolveIndex===""||!resolveBatch||!resolveCode||resolveReason.trim().length<5} onClick={()=>run(async()=>{const r=await request("reviews/"+report.id+"/market/resolve",{version:report.version,index:Number(resolveIndex),batch:Number(resolveBatch),code:resolveCode,reason:resolveReason});show({...report,market:r.market,version:r.version});setResolveIndex("");setResolveCode("");setResolveReason("")})}>Confirm for this review</Button>
                      </Stack>
                    </details>}
                    <Text size="sm" c="dimmed">Benchmark data unavailable. Original statement values remain unchanged.</Text>
                  </Stack></Paper>}
                  {report.status === "draft" ? (
                    <>
                      <Textarea
                        label="Observations"
                        value={report.notes}
                        onChange={(e) =>
                          show({ ...report, notes: e.target.value })
                        }
                      />
                      <TextInput
                        type="date"
                        label="Next review"
                        value={report.next_review || ""}
                        onChange={(e) =>
                          show({ ...report, next_review: e.target.value })
                        }
                      />
                      <Textarea
                        label="Actions, one per line"
                        value={report.actions.map((a) => a.task).join("\n")}
                        onChange={(e) =>
                          show({
                            ...report,
                            actions: e.target.value
                              .split("\n")
                              .map((task) => ({ task, status: "pending" })),
                          })
                        }
                      />
                      <Group>
                        {[false, true].map((final) => (
                          <Button
                            key={String(final)}
                            onClick={() =>
                              run(async () => {
                                const path = "reviews/" + report.id;
                                await request(
                                  path,
                                  {
                                    version: report.version,
                                    notes: report.notes,
                                    next_review: report.next_review || null,
                                    actions: report.actions.filter((a) =>
                                      a.task.trim(),
                                    ),
                                    final,
                                  },
                                  "PUT",
                                );
                                await refresh();
                                await load(id);
                                show(await request(path));
                              })
                            }
                          >
                            {final ? "Finalise" : "Save draft"}
                          </Button>
                        ))}
                      </Group>
                    </>
                  ) : (
                    <>
                      <Text>{report.notes}</Text>
                      {report.actions.map((a, i) => (
                        <NativeSelect
                          key={i}
                          label={a.task}
                          value={a.status}
                          data={["pending", "implemented", "declined"]}
                          onChange={(e) => {
                            const status = e.target.value;
                            void run(async () => {
                              const path = "reviews/" + report.id;
                              await request(
                                path +
                                  "/actions/" +
                                  i +
                                  "?version=" +
                                  report.version +
                                  "&status=" +
                                  status,
                                {},
                                "PATCH",
                              );
                              show(await request(path));
                            });
                          }}
                        />
                      ))}
                    </>
                  )}
                </Stack>
              </Paper>
            )}
          </>
        )}
      </Stack>
    </Container>
  );
}
