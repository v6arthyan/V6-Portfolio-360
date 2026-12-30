export const clients = [
  "Aditi Verma",
  "Nikhil Rao",
  "Meera Shah",
  "Arjun Das",
  "Diya Kapoor",
  "Kabir Sen",
].map((name, i) => ({
  name,
  id: i,
  value: [48, 32, 65, 25, 52, 78][i],
  score: [62, 84, 73, 89, 58, 77][i],
  branch: i < 3 ? "Lucknow" : "Gorakhpur",
  rm: i < 3 ? "Riya" : "Aman",
  date: [
    "2026-12-26",
    "2027-01-09",
    "2026-12-30",
    "2027-01-12",
    "2026-12-24",
    "2027-01-05",
  ][i],
  weights: [40 - 3 * i, 30, 15 + 3 * i, 10, 5],
}));
export const funds = [
  "Summit Flexi Cap",
  "Cedar Large Cap",
  "River Bond",
  "Amber Gold",
  "Horizon Hybrid SIF",
];
export const sections = ["Summary", "Holdings", "Overlap", "Scenario"];
export const initial = clients.map((c) => ({
  date: c.date,
  source: "CAS",
  status: "Due",
  shift: 0,
  notes: "",
  done: false,
  parts: sections,
}));
export type Review = (typeof initial)[number];
export const money = (v: number) =>
  "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " L";
export const colors = ["#1e528a", "#2ba999", "#f79540", "#9784cf"];
export const products = ["Equity funds", "Debt funds", "Gold", "Hybrid SIF"];
export function allocation(w: number[], shift = 0) {
  return [w[0] + w[1] - shift, w[2] + shift, w[3], w[4]];
}
