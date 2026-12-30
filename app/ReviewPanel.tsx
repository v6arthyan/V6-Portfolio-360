import {
  Badge,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  Paper,
  Progress,
  RingProgress,
  SimpleGrid,
  Slider,
  Stack,
  Table,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import {
  allocation,
  clients,
  colors,
  funds,
  money,
  products,
  Review,
  sections,
} from "./model";

export function GridTable({
  head,
  body,
}: {
  head: string[];
  body: React.ReactNode[][];
}) {
  return (
    <Table.ScrollContainer minWidth={480}>
      <Table verticalSpacing="md" highlightOnHover data={{ head, body }} />
    </Table.ScrollContainer>
  );
}
export function Breakdown({
  labels,
  values,
  title,
}: {
  labels: string[];
  values: number[];
  title: string;
}) {
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <Stack gap="sm">
      <RingProgress
        mx="auto"
        size={182}
        thickness={17}
        sections={values.map((v, i) => ({
          value: (100 * v) / (total || 1),
          color: colors[i],
        }))}
        label={
          <Text ta="center" fw={700} size="xl">
            {title}
          </Text>
        }
      />
      {labels.map((l, i) => (
        <Group justify="space-between" key={l}>
          <Group gap="xs">
            <Badge circle size="xs" color={colors[i]} />
            {l}
          </Group>
          <b>
            {values[i]}
            {total === 100 ? "%" : ""}
          </b>
        </Group>
      ))}
    </Stack>
  );
}
type Props = {
  id: number;
  review: Review;
  step: number;
  move: (n: number) => void;
  update: (p: Partial<Review>) => void;
  finish: () => void;
};
export default function ReviewPanel({
  id,
  review: r,
  step,
  move,
  update,
  finish,
}: Props) {
  const c = clients[id],
    current = allocation(c.weights),
    target = allocation(c.weights, r.shift);
  const holdings = (
    <GridTable
      head={["Scheme", "Growth plan", "Weight", "Value", "XIRR"]}
      body={funds.map((f, i) => [
        f,
        [0, 3].includes(i) ? "Direct" : "Regular",
        c.weights[i] + "%",
        money((c.value * c.weights[i]) / 100),
        [13.2, 9.1, 7.2, 11.8, 8.6][i] + "%",
      ])}
    />
  );
  const summary = (
    <SimpleGrid cols={{ base: 2, sm: 4 }}>
      {["Value", "Invested", "XIRR", "Health"].map((label, i) => (
        <Paper key={label} bg="gray.0" p="md">
          <Text c="dimmed" size="sm">
            {label}
          </Text>
          <Title order={3}>
            {
              [money(c.value), money(c.value * 0.8), "11.3%", c.score + "/100"][
                i
              ]
            }
          </Title>
        </Paper>
      ))}
    </SimpleGrid>
  );
  const overlap = (
    <Stack>
      <Title order={4}>Summit Flexi Cap × Cedar Large Cap</Title>
      <Text>56% weighted overlap across shared stocks</Text>
      <Progress value={56} color="orange" size="lg" />
      <GridTable
        head={["Holding", "Summit", "Cedar", "Lower weight"]}
        body={[
          ["Sample Bank", "9%", "7%", "7%"],
          ["Sample Tech", "6%", "8%", "6%"],
          ["Other common stocks", "—", "—", "43%"],
        ]}
      />
    </Stack>
  );
  const scenario = (
    <Stack>
      <GridTable
        head={["Product", "Current", "Proposed"]}
        body={products.map((p, i) => [p, current[i] + "%", target[i] + "%"])}
      />
      <Text>
        {r.shift
          ? "Model moving " +
            money((c.value * r.shift) / 100) +
            " from Cedar Large Cap to River Bond."
          : "No change modelled."}{" "}
        Taxes and exit loads excluded.
      </Text>
    </Stack>
  );
  const profile =
    r.source === "CAS"
      ? "Profile alignment unavailable without Mint data."
      : "Moderate risk profile · Imported from sample Mint report";
  const edit = (p: Partial<Review>) => update({ ...p, status: "Draft" });
  const tabs = ["Overview", "Schemes", "Overlap", "Rebalance", "Report"];
  return (
    <Paper p="lg" withBorder>
      <Stack gap="lg">
        <Group justify="space-between">
          <Title order={2}>{c.name}</Title>
          <Badge>{r.status}</Badge>
        </Group>
        {step === 0 ? (
          <>
            <NativeSelect
              label="Sample statement"
              value={r.source}
              data={["CAS", "Investwell Mint"]}
              onChange={(e) => edit({ source: e.target.value })}
            />
            <Text>{profile}</Text>
            {holdings}
            <Text c="teal.8">
              5 sample holdings reconciled · {money(c.value)}
            </Text>
            <Button
              onClick={() => {
                edit({});
                move(1);
              }}
            >
              Confirm sample import
            </Button>
          </>
        ) : (
          <>
            <Group visibleFrom="xs">
              {tabs.map((t, i) => (
                <Button
                  key={t}
                  variant={step === i + 1 ? "filled" : "light"}
                  onClick={() => move(i + 1)}
                >
                  {t}
                </Button>
              ))}
            </Group>
            <NativeSelect
              hiddenFrom="xs"
              data={tabs}
              value={tabs[step - 1]}
              onChange={(e) => move(tabs.indexOf(e.target.value) + 1)}
            />
            {step === 1 && (
              <>
                {summary}
                <SimpleGrid cols={{ base: 1, sm: 2 }}>
                  <Stack>
                    <Title order={3}>Review priorities</Title>
                    <Text>
                      Summit and Cedar share 56% weighted overlap. Check
                      exposure before adding to either scheme.
                    </Text>
                    <Text c="dimmed">{profile}</Text>
                    <Text>Portfolio XIRR 11.3% · Benchmark 12.6%</Text>
                    <Button onClick={() => move(3)}>Explore overlap</Button>
                  </Stack>
                  <Breakdown
                    values={current}
                    labels={products}
                    title={money(c.value)}
                  />
                </SimpleGrid>
              </>
            )}
            {step === 2 && (
              <>
                {holdings}
                <Text>
                  Hybrid SIF equity exposure · Long 55% · Short 15% · Net 40% of
                  strategy NAV
                </Text>
              </>
            )}
            {step === 3 && (
              <>
                {overlap}
                <Button onClick={() => move(4)}>Simulate changes</Button>
              </>
            )}
            {step === 4 && (
              <>
                <Text>
                  Shift {r.shift} percentage points from equity to debt
                </Text>
                <Slider
                  thumbLabel="Equity to debt"
                  max={30}
                  value={r.shift}
                  onChange={(shift) => edit({ shift })}
                />
                {scenario}
                <Button onClick={() => move(5)}>Prepare report</Button>
              </>
            )}
            {step === 5 && (
              <>
                <Checkbox.Group
                  value={r.parts}
                  onChange={(parts) => edit({ parts })}
                >
                  <Group>
                    {sections.map((s) => (
                      <Checkbox key={s} value={s} label={s} />
                    ))}
                  </Group>
                </Checkbox.Group>
                <Textarea
                  label="RM notes · fictional examples only"
                  value={r.notes}
                  onChange={(e) => edit({ notes: e.target.value })}
                />
                <div id="report">
                  <Stack>
                    <Title order={3}>V6 Portfolio 360 · {c.name}</Title>
                    <Text>30 December 2026 · Sample review · {r.status}</Text>
                    {[summary, holdings, overlap, scenario].map(
                      (part, i) =>
                        r.parts.includes(sections[i]) && (
                          <div key={i}>{part}</div>
                        ),
                    )}
                    <Text>{r.notes}</Text>
                    <Text size="xs">
                      Fictional illustration only. Not for distribution or
                      investment decisions.
                    </Text>
                  </Stack>
                </div>
                <Group>
                  <Button
                    disabled={!r.parts.length}
                    variant="light"
                    onClick={() => window.print()}
                  >
                    Print / PDF
                  </Button>
                  <Button disabled={!r.parts.length} onClick={finish}>
                    Finalise & schedule
                  </Button>
                </Group>
              </>
            )}
          </>
        )}
      </Stack>
    </Paper>
  );
}
