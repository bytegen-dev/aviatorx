use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("CjT42MZzbistQRYPxtfzibvNqx9bSgz6qC2QBxRhQUyJ");

/// AviatorX: a simple parimutuel flight prediction market (devnet demo).
///
/// One question per market: **will this flight arrive AFTER its scheduled
/// arrival time?**  Users bet SOL on LATE or ON TIME.
///
/// - Betting is open only until the scheduled departure. Once a flight has
///   taken off, nobody can bet on it any more (enforced here, on-chain).
/// - After the flight lands, the market authority reports the actual arrival
///   time. The program itself compares it with the scheduled time to decide
///   the winning side (late = actual > scheduled).
/// - Winners split the whole pool pro rata to their stake.
///
/// - If a flight is cancelled or diverted (or there is no reliable data), the authority can cancel the
///   market and everyone claims their full stake back.
///
/// Funds live in the Market PDA itself, so no token accounts are needed.
#[program]
pub mod aviatorx {
    use super::*;

    /// Open a market for one flight. `dep_ts` / `arr_ts` are the *scheduled*
    /// departure and arrival times (unix seconds). The UI only creates
    /// markets through the seed script, regular users just bet.
    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        flight: String,
        origin: String,
        destination: String,
        dep_ts: i64,
        arr_ts: i64,
    ) -> Result<()> {
        require!(flight.len() <= MAX_FLIGHT, AviatorError::TextTooLong);
        require!(origin.len() <= MAX_AIRPORT, AviatorError::TextTooLong);
        require!(destination.len() <= MAX_AIRPORT, AviatorError::TextTooLong);
        require!(
            dep_ts > Clock::get()?.unix_timestamp,
            AviatorError::AlreadyDeparted
        );
        require!(arr_ts > dep_ts, AviatorError::BadSchedule);

        let market = &mut ctx.accounts.market;
        market.authority = ctx.accounts.authority.key();
        market.market_id = market_id;
        market.flight = flight;
        market.origin = origin;
        market.destination = destination;
        market.dep_ts = dep_ts;
        market.arr_ts = arr_ts;
        market.late_pool = 0;
        market.ontime_pool = 0;
        market.resolved = false;
        market.outcome_late = false;
        market.actual_arr_ts = 0;
        market.bump = ctx.bumps.market;
        Ok(())
    }

    /// Bet on LATE (`bet_late = true`) or ON TIME (`false`).
    /// Only possible before the scheduled departure.
    pub fn place_bet(ctx: Context<PlaceBet>, bet_late: bool, amount: u64) -> Result<()> {
        require!(amount > 0, AviatorError::ZeroAmount);

        let market = &mut ctx.accounts.market;
        require!(!market.resolved, AviatorError::AlreadyResolved);
        require!(
            Clock::get()?.unix_timestamp < market.dep_ts,
            AviatorError::AlreadyDeparted
        );

        // Move SOL from the bettor into the market PDA.
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: market.to_account_info(),
                },
            ),
            amount,
        )?;

        let position = &mut ctx.accounts.position;
        if bet_late {
            position.late_stake = position.late_stake.checked_add(amount).ok_or(AviatorError::Overflow)?;
            market.late_pool = market.late_pool.checked_add(amount).ok_or(AviatorError::Overflow)?;
        } else {
            position.ontime_stake = position.ontime_stake.checked_add(amount).ok_or(AviatorError::Overflow)?;
            market.ontime_pool = market.ontime_pool.checked_add(amount).ok_or(AviatorError::Overflow)?;
        }
        position.market = market.key();
        position.user = ctx.accounts.user.key();
        position.bump = ctx.bumps.position;
        Ok(())
    }

    /// The authority reports when the flight actually arrived. The program
    /// decides the outcome: late if `actual_arr_ts > arr_ts`.
    pub fn resolve(ctx: Context<Resolve>, actual_arr_ts: i64) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(!market.resolved, AviatorError::AlreadyResolved);
        require!(
            actual_arr_ts > market.dep_ts && actual_arr_ts <= Clock::get()?.unix_timestamp,
            AviatorError::BadArrivalTime
        );
        market.resolved = true;
        market.actual_arr_ts = actual_arr_ts;
        market.outcome_late = actual_arr_ts > market.arr_ts;
        Ok(())
    }

    /// The authority cancels a market that can't be settled normally: the flight was cancelled or
    /// diverted, or there is no reliable arrival data. Everyone can then claim their full stake back.
    ///
    /// A cancelled market is stored as resolved with `actual_arr_ts == 0` (a real arrival is always
    /// after departure, so 0 can never be a real arrival time). See `Market::is_cancelled`.
    pub fn cancel_market(ctx: Context<CancelMarket>) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(!market.resolved, AviatorError::AlreadyResolved);
        market.resolved = true;
        market.outcome_late = false;
        market.actual_arr_ts = 0;
        Ok(())
    }

    /// Winners claim their share. If nobody backed the winning side,
    /// everyone is refunded their stake.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let market = &ctx.accounts.market;
        let position = &mut ctx.accounts.position;
        require!(market.resolved, AviatorError::NotResolved);
        require!(!position.claimed, AviatorError::AlreadyClaimed);

        let total = market.late_pool as u128 + market.ontime_pool as u128;
        let (winning_pool, my_stake) = if market.outcome_late {
            (market.late_pool, position.late_stake)
        } else {
            (market.ontime_pool, position.ontime_stake)
        };

        // Cancelled markets and markets nobody won both refund the stake.
        let payout: u64 = if market.is_cancelled() || winning_pool == 0 {
            position.late_stake + position.ontime_stake
        } else {
            (my_stake as u128 * total / winning_pool as u128) as u64
        };
        require!(payout > 0, AviatorError::NothingToClaim);

        position.claimed = true;

        // The market PDA is program-owned, so we can debit it directly.
        ctx.accounts.market.sub_lamports(payout)?;
        ctx.accounts.user.add_lamports(payout)?;
        Ok(())
    }
}

// ---------- accounts ----------

const MAX_FLIGHT: usize = 12;
const MAX_AIRPORT: usize = 4; // IATA code, e.g. "JFK"

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub authority: Pubkey,
    pub market_id: u64,
    #[max_len(MAX_FLIGHT)]
    pub flight: String,
    #[max_len(MAX_AIRPORT)]
    pub origin: String,
    #[max_len(MAX_AIRPORT)]
    pub destination: String,
    /// Scheduled departure. Betting closes here.
    pub dep_ts: i64,
    /// Scheduled arrival. The question is: does the flight land after this?
    pub arr_ts: i64,
    pub late_pool: u64,
    pub ontime_pool: u64,
    pub resolved: bool,
    pub outcome_late: bool,
    pub actual_arr_ts: i64,
    pub bump: u8,
}

impl Market {
    /// True if the authority cancelled this market (see `cancel_market`).
    pub fn is_cancelled(&self) -> bool {
        self.resolved && self.actual_arr_ts == 0
    }
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub user: Pubkey,
    pub late_stake: u64,
    pub ontime_stake: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", authority.key().as_ref(), &market_id.to_le_bytes()],
        bump
    )]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PlaceBet<'info> {
    #[account(
        mut,
        seeds = [b"market", market.authority.as_ref(), &market.market_id.to_le_bytes()],
        bump = market.bump
    )]
    pub market: Account<'info, Market>,
    #[account(
        init_if_needed,
        payer = user,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(mut, has_one = authority @ AviatorError::Unauthorized)]
    pub market: Account<'info, Market>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct CancelMarket<'info> {
    #[account(mut, has_one = authority @ AviatorError::Unauthorized)]
    pub market: Account<'info, Market>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub market: Account<'info, Market>,
    #[account(
        mut,
        has_one = market,
        has_one = user,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
}

#[error_code]
pub enum AviatorError {
    #[msg("Text is too long")]
    TextTooLong,
    #[msg("Scheduled arrival must be after scheduled departure")]
    BadSchedule,
    #[msg("Betting is closed: this flight has already departed")]
    AlreadyDeparted,
    #[msg("Bet amount must be greater than zero")]
    ZeroAmount,
    #[msg("Market is already resolved")]
    AlreadyResolved,
    #[msg("Actual arrival must be after departure and not in the future")]
    BadArrivalTime,
    #[msg("Market is not resolved yet")]
    NotResolved,
    #[msg("Already claimed")]
    AlreadyClaimed,
    #[msg("Nothing to claim")]
    NothingToClaim,
    #[msg("Only the market authority can do this")]
    Unauthorized,
    #[msg("Math overflow")]
    Overflow,
}
