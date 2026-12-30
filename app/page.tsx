"use client";
import { useState } from "react";
import { useLocalStorage } from "@mantine/hooks";
import {
  Avatar,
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
} from "@mantine/core";
import {
  Plus,
  Search,
  Users,
  Wallet,
  CalendarDays,
  CheckCircle,
} from "lucide-react";
import ReviewPanel, { Breakdown, GridTable } from "./ReviewPanel";
import { clients, funds, initial, money, Review } from "./model";

export default function Workspace() {
  const [reviews, setReviews] = useLocalStorage({
    key: "v6-demo-reviews",
    defaultValue: initial,
  });
  const [ratings, setRatings] = useLocalStorage<string[]>({
    key: "v6-demo-ratings",
    defaultValue: funds.map((_, i) => (i === 1 ? "Watchlist" : "Approved")),
  });
  const [role, setRole] = useState("RM"),
    [branch, setBranch] = useState("All branches"),
    [view, setView] = useState("Dashboard"),
    [query, search] = useState(""),
    [id, pick] = useState(0),
    [step, move] = useState(0);
  const manager = role !== "RM";
  const list = clients.filter((c) =>
    manager
      ? branch === "All branches" || branch === c.branch
      : c.rm === "Riya",
  );
  const completed = list.filter((c) => reviews[c.id].status === "Final");
  const due = list.filter(
    (c) =>
      reviews[c.id].status !== "Final" && reviews[c.id].date <= "2026-12-30",
  );
  const nav = [
    "Dashboard",
    "Clients",
    "Follow-ups",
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
    setReviews((old) => old.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const filtered = list
    .filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => reviews[a.id].date.localeCompare(reviews[b.id].date));
  const queue = (
    <Paper withBorder p="lg" miw={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={3}>Review queue</Title>
          <TextInput
            placeholder="Find client"
            leftSection={<Search size={16} />}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </Group>
        <GridTable
          head={["Client", "Value", "Health", "Review date", "Status", ""]}
          body={filtered.map((c) => {
            const r = reviews[c.id];
            return [
              <Box key={c.id}>
                <Text fw={600}>{c.name}</Text>
                {manager && (
                  <Text size="xs" c="dimmed">
                    {c.rm} · {c.branch}
                  </Text>
                )}
              </Box>,
              money(c.value),
              <Badge
                key="score"
                color={c.score < 70 ? "orange" : "teal"}
                variant="light"
              >
                {c.score}/100
              </Badge>,
              r.date,
              r.status,
              <Button
                key="open"
                size="xs"
                variant="light"
                onClick={() => open(c.id, r.status === "Due" ? 0 : 1)}
              >
                Open →
              </Button>,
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
              aria-label="Demo role"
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
                30 Dec 2026 · Demo only · Use fictional data
              </Text>
              <Title order={1} c="#142e4f">
                {view === "Dashboard"
                  ? manager
                    ? "Management overview"
                    : "Welcome back, Riya"
                  : view}
              </Title>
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
                  onClick={() => open(list[0].id, 0)}
                >
                  New review
                </Button>
              )}
            </Group>
          </Group>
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
                  <Title order={3}>Portfolio health</Title>
                  <Breakdown
                    title={list.length + " clients"}
                    labels={["80–100", "70–79", "Below 70"]}
                    values={[
                      list.filter((c) => c.score >= 80).length,
                      list.filter((c) => c.score >= 70 && c.score < 80).length,
                      list.filter((c) => c.score < 70).length,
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
                id={id}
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
          {view === "Research" && (
            <Paper p="lg" withBorder>
              <Stack>
                {funds.map((f, i) => (
                  <Group key={f} justify="space-between">
                    {f}
                    <NativeSelect
                      aria-label={f}
                      data={["Approved", "Watchlist", "Restricted"]}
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
              <Text>Access preview · Google Workspace disconnected</Text>
              <GridTable
                head={["Employee", "Role", "Scope"]}
                body={[
                  ["Riya", "RM", "Assigned clients"],
                  ["Aman", "RM", "Assigned clients"],
                  ["Neha", "Management", "All clients"],
                  ["Dev", "Super Admin", "System settings"],
                ]}
              />
            </Paper>
          )}
          <Text ta="center" size="xs" c="dimmed">
            V6 Arthgyan LLP · Simulated imports and analytics · Demo edits stay
            in this browser
          </Text>
        </Stack>
      </Container>
    </Box>
  );
}
