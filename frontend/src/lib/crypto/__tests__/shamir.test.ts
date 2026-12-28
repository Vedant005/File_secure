import { describe, it, expect } from "vitest";
import { combineShares, splitSecret } from "../shamir";

describe("Shamir's Secret Sharing (GF(2^8))", () => {
  it("splits and recovers secrets with any K-of-N subset in any order", () => {
    const secret = new TextEncoder().encode("correct-horse-battery-staple-pq-2026!");
    const shares = splitSecret(secret, 5, 3);
    expect(shares).toHaveLength(5);
    shares.forEach((s) => expect(s.startsWith("FSS1:3:")).toBe(true));

    // Recover using [5, 2, 4] out of order
    const rec1 = combineShares([shares[4], shares[1], shares[3]]);
    expect(new TextDecoder().decode(rec1)).toBe("correct-horse-battery-staple-pq-2026!");

    // Recover using [1, 3, 2]
    const rec2 = combineShares([shares[0], shares[2], shares[1]]);
    expect(Array.from(rec2)).toEqual(Array.from(secret));
  });

  it("rejects too few shares, duplicates, and corrupted checksums", () => {
    const secret = new TextEncoder().encode("my-key-material");
    const shares = splitSecret(secret, 3, 2);

    expect(() => combineShares([shares[0]])).toThrow();
    expect(() => combineShares([shares[0], shares[0]])).toThrow(/Duplicate/);

    const corrupted = shares[1].slice(0, -1) + (shares[1].endsWith("0") ? "1" : "0");
    expect(() => combineShares([shares[0], corrupted])).toThrow(/checksum/);

    const higherThreshold = splitSecret(secret, 4, 3);
    expect(() => combineShares([higherThreshold[0], higherThreshold[1]])).toThrow(
      /Need at least 3/
    );
  });
});
