"use client";
import { useState, useRef, useEffect } from "react";
import Script from "next/script";
import {
  Container,
  Stack,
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
    show(null);
    setHistory([]);
    if (cid) setHistory(await request("clients/" + cid + "/history"));
  }
  async function refresh() {
    setList((await request("dashboard")).clients);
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
