import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { assert } from "chai";
import { Aviatorx } from "../target/types/aviatorx";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

describe("aviatorx", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.aviatorx as Program<Aviatorx>;
  const authority = (provider.wallet as anchor.Wallet).payer;

  const alice = Keypair.generate(); // bets LATE
  const bob = Keypair.generate(); // bets ON TIME

  let nextId = 1;
  const marketPda = (id: number) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("market"), authority.publicKey.toBuffer(), new BN(id).toArrayLike(Buffer, "le", 8)],
      program.programId
    )[0];
  const positionPda = (market: PublicKey, user: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("position"), market.toBuffer(), user.toBuffer()],
      program.programId
    )[0];

  /** Creates a market departing in `depIn` seconds, scheduled to arrive 1s later. */
  const newMarket = async (depIn = 2) => {
    const id = nextId++;
    const dep = nowSec() + depIn;
    const arr = dep + 1;
    await program.methods
      .createMarket(new BN(id), "AX101", "JFK", "LHR", new BN(dep), new BN(arr))
      .accounts({ authority: authority.publicKey })
      .rpc();
    return { market: marketPda(id), dep, arr };
  };

  const bet = (market: PublicKey, user: Keypair, late: boolean, sol: number) =>
    program.methods
      .placeBet(late, new BN(sol * LAMPORTS_PER_SOL))
      .accounts({ market, user: user.publicKey })
      .signers([user])
      .rpc();

  const resolve = (market: PublicKey, actualArr: number, signer: Keypair = authority) =>
    program.methods
      .resolve(new BN(actualArr))
      .accounts({ market, authority: signer.publicKey })
      .signers(signer === authority ? [] : [signer])
      .rpc();

  const claim = (market: PublicKey, user: Keypair) =>
    program.methods
      .claim()
      .accounts({ market, position: positionPda(market, user.publicKey), user: user.publicKey })
      .signers([user])
      .rpc();

  const expectFail = async (p: Promise<unknown>, msg: string) => {
    try {
      await p;
    } catch (e: any) {
      assert.include(String(e), msg);
      return;
    }
    assert.fail(`expected failure containing "${msg}"`);
  };

  /** Waits until the flight has departed AND the scheduled arrival has passed. */
  const waitUntilAfter = (ts: number) => sleep(Math.max(0, (ts + 2 - nowSec()) * 1000));

  before(async () => {
    for (const kp of [alice, bob]) {
      const sig = await provider.connection.requestAirdrop(kp.publicKey, 5 * LAMPORTS_PER_SOL);
      await provider.connection.confirmTransaction(sig, "confirmed");
    }
  });

  it("LATE wins: no bets after departure, program decides the outcome", async () => {
    const { market, dep, arr } = await newMarket(2);
    await bet(market, alice, true, 1);
    await bet(market, bob, false, 1);

    const m = await program.account.market.fetch(market);
    assert.equal(m.latePool.toNumber(), LAMPORTS_PER_SOL);
    assert.equal(m.ontimePool.toNumber(), LAMPORTS_PER_SOL);

    await waitUntilAfter(arr);

    // the flight has departed: betting is locked
    await expectFail(bet(market, alice, true, 1), "AlreadyDeparted");

    // only the authority may report the arrival
    await expectFail(resolve(market, arr + 1, alice), "Unauthorized");
    // arrival can't be in the future, or before departure
    await expectFail(resolve(market, nowSec() + 1000), "BadArrivalTime");
    await expectFail(resolve(market, dep - 10), "BadArrivalTime");

    // landed 1s after the schedule -> LATE
    await resolve(market, arr + 1);
    assert.isTrue((await program.account.market.fetch(market)).outcomeLate);

    const before = await provider.connection.getBalance(alice.publicKey);
    await claim(market, alice);
    const after = await provider.connection.getBalance(alice.publicKey);
    assert.equal(after - before, 2 * LAMPORTS_PER_SOL, "late bettor takes the whole pool");

    await expectFail(claim(market, alice), "AlreadyClaimed");
    await expectFail(claim(market, bob), "NothingToClaim");
  });

  it("ON TIME wins when the flight lands exactly on schedule", async () => {
    const { market, arr } = await newMarket(2);
    await bet(market, alice, true, 1);
    await bet(market, bob, false, 1);
    await waitUntilAfter(arr);

    await resolve(market, arr); // not after the schedule -> on time
    assert.isFalse((await program.account.market.fetch(market)).outcomeLate);

    const before = await provider.connection.getBalance(bob.publicKey);
    await claim(market, bob);
    const after = await provider.connection.getBalance(bob.publicKey);
    assert.equal(after - before, 2 * LAMPORTS_PER_SOL);
    await expectFail(claim(market, alice), "NothingToClaim");
  });

  it("refunds everyone if nobody backed the winning side", async () => {
    const { market, arr } = await newMarket(2);
    await bet(market, bob, false, 1); // everyone says on time...
    await waitUntilAfter(arr);
    await resolve(market, arr + 1); // ...but it lands late

    const before = await provider.connection.getBalance(bob.publicKey);
    await claim(market, bob);
    const after = await provider.connection.getBalance(bob.publicKey);
    assert.equal(after - before, LAMPORTS_PER_SOL);
  });

  it("rejects bad schedules and zero bets", async () => {
    const t = nowSec();
    // departure already in the past
    await expectFail(
      program.methods
        .createMarket(new BN(98), "AX1", "JFK", "LHR", new BN(t - 60), new BN(t + 60))
        .accounts({ authority: authority.publicKey })
        .rpc(),
      "AlreadyDeparted"
    );
    // arrival not after departure
    await expectFail(
      program.methods
        .createMarket(new BN(99), "AX1", "JFK", "LHR", new BN(t + 600), new BN(t + 600))
        .accounts({ authority: authority.publicKey })
        .rpc(),
      "BadSchedule"
    );
    const { market } = await newMarket(60);
    await expectFail(bet(market, alice, true, 0), "ZeroAmount");
  });

  const cancelMarket = (market: PublicKey, signer: Keypair = authority) =>
    program.methods
      .cancelMarket()
      .accounts({ market, authority: signer.publicKey } as any)
      .signers(signer === authority ? [] : [signer])
      .rpc();

  it("cancel refunds everyone their exact stake, and only the authority can cancel", async () => {
    const { market, arr } = await newMarket(60); // still open for betting
    await bet(market, alice, true, 1);
    await bet(market, bob, false, 0.5);

    await expectFail(cancelMarket(market, alice), "Unauthorized");
    await cancelMarket(market);

    const m = await program.account.market.fetch(market);
    assert.isTrue(m.resolved, "a cancelled market is stored as resolved");
    assert.equal(m.actualArrTs.toNumber(), 0, "with no arrival time");

    // nothing else can happen to a cancelled market
    await expectFail(bet(market, alice, true, 1), "AlreadyResolved");
    await expectFail(resolve(market, arr + 1), "AlreadyResolved");
    await expectFail(cancelMarket(market), "AlreadyResolved");

    const aliceBefore = await provider.connection.getBalance(alice.publicKey);
    await claim(market, alice);
    assert.equal((await provider.connection.getBalance(alice.publicKey)) - aliceBefore, 1 * LAMPORTS_PER_SOL);

    const bobBefore = await provider.connection.getBalance(bob.publicKey);
    await claim(market, bob);
    assert.equal((await provider.connection.getBalance(bob.publicKey)) - bobBefore, 0.5 * LAMPORTS_PER_SOL);

    await expectFail(claim(market, alice), "AlreadyClaimed");
  });

  it("a flight that already departed can still be cancelled and refunded", async () => {
    const { market, arr } = await newMarket(2);
    await bet(market, alice, false, 0.25);
    await waitUntilAfter(arr);
    await cancelMarket(market);
    const before = await provider.connection.getBalance(alice.publicKey);
    await claim(market, alice);
    assert.equal((await provider.connection.getBalance(alice.publicKey)) - before, 0.25 * LAMPORTS_PER_SOL);
  });
});
