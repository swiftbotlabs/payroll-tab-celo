import { describe, it, expect } from "vitest";
import { check, record, validate, setPayee, dayOf, DAY, type Policy, type State } from "../src/policy.js";

const A = "0x1111111111111111111111111111111111111111", B = "0x2222222222222222222222222222222222222222", C = "0x3333333333333333333333333333333333333333";
const t0 = 1_764_158_400; // 2025-11-26 12:00 UTC
const U = (x: number) => BigInt(Math.round(x * 1e6));
const pol = (): Policy => ({ perPayout: U(20), dailyCap: U(50), payeeHoldSecs: 3600, expiresAt: 0,
  payees: [{ name: "ada", address: A, token: "cNGN", usableAt: 0 }, { name: "bruno", address: B, token: "wBRL", usableAt: t0 + 600 }] });
const st = (): State => ({ spentToday: 0n, spentDay: 0, frozen: false, balance: U(100) });
const r = (payee: string, amt: number, now = t0) => ({ payee, amount: U(amt), now });

describe("policy", () => {
  it("allows a normal payout", () => expect(check(pol(), st(), r("ada", 10))).toEqual({ kind: "allow", reason: "" }));
  it("per-payout boundary", () => {
    expect(check(pol(), st(), r("ada", 20)).kind).toBe("allow");
    expect(check(pol(), st(), r("ada", 20.000001))).toEqual({ kind: "hold", reason: "over-per-payout" });
  });
  it("daily cap boundary and rollover", () => {
    const s = { ...st(), spentToday: U(30), spentDay: dayOf(t0) };
    expect(check(pol(), s, r("ada", 20)).kind).toBe("allow");
    expect(check(pol(), { ...s, spentToday: U(30.000001) }, r("ada", 20)).reason).toBe("over-daily-cap");
    expect(check(pol(), { ...s, spentToday: U(50), spentDay: dayOf(t0) - 1 }, r("ada", 20)).kind).toBe("allow");
  });
  it("unknown payee is refused", () => expect(check(pol(), st(), r("eve", 1)).reason).toBe("unknown-payee"));
  it("payee hold, to the second", () => {
    expect(check(pol(), st(), r("bruno", 1, t0 + 599)).reason).toBe("payee-hold");
    expect(check(pol(), st(), r("bruno", 1, t0 + 600)).kind).toBe("allow");
  });
  it("hard limits beat soft ones and approvals", () => {
    expect(check(pol(), { ...st(), frozen: true }, { ...r("ada", 1), ownerApproved: true }).reason).toBe("frozen");
    expect(check(pol(), { ...st(), balance: U(5) }, r("ada", 30)).reason).toBe("insufficient-balance");
    expect(check({ ...pol(), expiresAt: t0 }, st(), r("ada", 1)).reason).toBe("policy-expired");
    expect(check(pol(), st(), { ...r("ada", 1), sessionExpiresAt: t0 }).reason).toBe("session-expired");
    expect(check(pol(), st(), r("ada", 0)).reason).toBe("bad-amount");
    expect(check(pol(), st(), { ...r("eve", 1), ownerApproved: true }).reason).toBe("unknown-payee");
  });
  it("approval lifts holds only", () => {
    expect(check(pol(), st(), { ...r("ada", 40), ownerApproved: true }).kind).toBe("allow");
    expect(check(pol(), st(), { ...r("bruno", 1), ownerApproved: true }).kind).toBe("allow");
  });
  it("record + misuse", () => {
    const s = record(st(), U(10), t0);
    expect([s.balance, s.spentToday, s.spentDay]).toEqual([U(90), U(10), dayOf(t0)]);
    expect(record(s, U(5), t0 + DAY).spentToday).toBe(U(5));
    for (const a of [0, -1, 1000]) expect(() => record(st(), U(a), t0)).toThrow();
  });
  it("changing an address restarts the hold; same address keeps it", () => {
    const p = setPayee(pol(), "ada", C, "cNGN", t0);
    expect(p.payees.find((x) => x.name === "ada")!.usableAt).toBe(t0 + 3600);
    expect(check(p, st(), r("ada", 1, t0 + 10)).reason).toBe("payee-hold");
    expect(setPayee(pol(), "ada", A, "cNGN", t0)).toEqual(pol());
    expect(setPayee(pol(), "ada", A, "wBRL", t0).payees.find((x) => x.name === "ada")!.usableAt).toBe(0);
  });
  it("validate", () => {
    expect(validate(pol())).toBe("");
    const bad: Array<(p: Policy) => void> = [(p) => (p.dailyCap = -1n), (p) => (p.perPayout = U(60)), (p) => (p.payees[1].name = "ada"),
      (p) => (p.payees[1].address = A), (p) => (p.payees[0].name = "Ada!"), (p) => (p.payees[0].address = "0x12" as any)];
    for (const m of bad) { const p = pol(); m(p); expect(validate(p)).not.toBe(""); }
  });
});
