# ESPN Fantasy Basketball Helper

A Chrome extension that builds extra views into ESPN's fantasy basketball site
(`fantasy.espn.com/basketball`), inside ESPN's own pages and in ESPN's style:

- **Day tabs with daily scores** on FantasyCast and the box score; game counts and lineup flags (benched players with a game, starters with none) on your team page
- **League scoreboard**: the top-5 race (teams near the line highlighted), games left, gap to 5th, and simulated win / top-5 odds
- **Future matchups** on the scoreboard: pick a week that hasn't started to see every matchup projected from today's rosters, with injuries, return dates and each player's own risk of missing games
- **Standings with our own playoff odds**: records split into head-to-head and top-5 bonus wins, projected points per week, projected record, and Playoff % / Bye % from a season simulation
- **Win probability over the week** on FantasyCast
- **Free-agent planner** on Add Players: games each free agent would give you this week, the best drop, and the net points (sortable)
- **This week's games, depth chart and last-5 average** in ESPN's player card
- **Options**: per-player overrides (points per game, play chance, rests on back-to-backs) and the live refresh rate

It is read-only: it uses the same data ESPN's pages load with your login, and never adds,
drops, trades or changes lineups. Built for an ESPN **H2H Points** league with daily
lineups; other formats (categories, roto, weekly lineups) are untested and likely wrong.
Not affiliated with or endorsed by ESPN.

## Install

> **Use the release zip, not the green "Code → Download ZIP" button.** That button gives
> the source code without the built files, and Chrome refuses it with
> *"Could not load javascript 'dist/page.js' for script. Could not load manifest."*

1. Download `espn-fantasy-helper-<version>.zip` (under **Assets**) from the
   [latest release](https://github.com/TrashyTuber/espn-fantasy-helper/releases/latest) and unzip it.
   The folder you pick in step 3 should have `manifest.json` and a `dist` folder directly inside it.
2. Open `chrome://extensions` in Chrome (or another Chromium browser: Edge, Brave, Arc).
3. Turn on **Developer mode** (top right), click **Load unpacked**, and pick the unzipped folder.
4. Open your league on `fantasy.espn.com` while signed in. Your team is found from your
   login; if it isn't, open a page whose link has `teamId=` in it (e.g. your team page).

To update: download the new zip, replace the folder's contents, and click the reload icon
on the extension's card in `chrome://extensions`.

Your options (overrides, refresh rate) are saved in Chrome's sync storage, not in the folder.

## Privacy

Nothing leaves your browser except requests to ESPN's own APIs (the same ones the site
uses) and ESPN's public depth-chart API. No analytics, no other servers.

## Build from source

```
npm install
npm run build        # or: npm run watch
```

Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → pick this folder.
After a rebuild, click the reload icon on the extension card and refresh the ESPN tab.
`npm run package` builds `espn-fantasy-helper-<version>.zip`, the file attached to releases.

Releases: bump `version` in `manifest.json` and `package.json`, then push a tag `v<version>`;
the GitHub Actions workflow builds the zip and publishes the release.

## Layout

- `src/api.js` — every ESPN call, with an in-memory cache
- `src/league.js` — pure helpers over ESPN JSON (no DOM, no fetching)
- `src/model.js` — projections (avg of season and last-15 FP/G; season only if fewer than 3 recent games), play chance (0.97 / 0.75 DTD / 0 out), slot matching by position, and `dayGames` (games that count + expected points per team per day)
- `src/sim.js` — Monte Carlo simulation (10,000 weeks): play chance x normal draw per game (31% spread, min 9), slot matching per run, shared per-team factor (8%) on remaining points. Runs in a Web Worker built from a Blob URL (no extra permission); falls back to the main thread. Gives H2H win % and top-5 % (scoreboard) and win % in the FantasyCast header (`src/inject/winOdds.js`). Reruns when scores change, at most once a minute.
  - Injuries: every game a player plays carries a 2.5% chance he gets hurt (scores part of that game, misses the rest of the week). Day-to-day players play their next game 70% of the time; a miss is followed by another miss half the time, so absences carry across days. Healthy players sit 3% of games (rest).
  - Calibrated on completed weeks 5-8 (20 matchups; forecasts made at the start of each week, Wednesday and Friday, using only game logs from before that day). Settled on team spread 13%, game spread 31%, injury rate 3.5%. With those, 80% ranges caught 84% of finals and 50% ranges 56%; average bias about 0; teams given ~91% won ~86-90%. The old settings (8% team spread) were overconfident: ~92% favourites won 83%. Start-of-week H2H odds are only a little better than a coin flip (log-loss 0.69); by Wednesday 0.49 and Friday 0.45. Small sample; worth redoing as the season goes on.
  - Output also has each team's final-score percentiles (scoreboard range bars in the Proj column) and a histogram of the H2H margin (FantasyCast chart, `src/inject/simChart.js`).
- `src/inject/dayTabs.js` — the FantasyCast / box score linescore: a row per team, a column per day (points, and games that count underneath), Week and Proj columns; clicking a column drives ESPN's hidden View dropdown.
- `src/main/netSort.js` — the only code that runs in ESPN's own page (built to `dist/page.js`): the request hook behind the Net sort
- `src/settings.js` — the options page's settings (overrides, refresh rate), read by the model; `src/options.js` + `options.html` — the options page
- `src/injuries.js` — expected return dates from ESPN's NBA injury report, as scoring periods
- `src/notice.js` — the "data unavailable" line at the top of the page
- `src/content.js` — router: picks a page module, re-applies its additions after every ESPN re-render
- `src/pages/team.js` — team page: lineup flags in the slot column (`src/inject/lineupFlags.js`); game counts and daily score vs opponent on the lineup date carousel; GMS (with TOTALS) and L5 AVG columns
- `src/pages/fantasycast.js` — FantasyCast: the View dropdown becomes day tabs with both teams' points and games per day
- `src/pages/matchupContext.js` — shared setup for one-matchup pages (team detection, live points, per-day rosters)
- `src/pages/matchup.js` — box score page: same day tabs, plus clickable day headers, daily winner, games per team per day, L5 AVG column
- `src/pages/scoreboard.js` — league scoreboard: Top-5 race table (points, games left, gap to 5th, H2H, results if it holds, record after), Week/day switcher, weekly rank on each matchup card
- `src/gameProj.js` — per-game projection adjustments (missing teammates, opponent)
- `src/risk.js` — each player's chance of missing games (this season's misses, last season's games played); `src/ahead.js` — the week-ahead simulation; `src/pages/scoreboardAhead.js` + `src/inject/aheadTable.js` — the scoreboard for a week that hasn't started
- `src/pages/standings.js` — standings page: our League Standings table in place of ESPN's (`src/inject/standings.js`), with playoff and bye odds from the season simulation in `src/season.js`
- `src/pages/playerCard.js` — every league page: L5 AVG and GAMES WK in ESPN's player card popup (any player, fetched on open)
- `src/pages/freeAgents.js` — Add Players: free-agent planner on recent form: a one-line summary above ESPN's table and GAMES / DROP / NET columns on it; model in `src/pickups.js`
- `src/inject/` — the DOM code that edits ESPN's own elements (carousel, daily table, player tables)
- `fixtures/` (not in the repo) — saved API responses from a real league, for local testing; git-ignored because they hold other managers' names and ids

## Notes

- Weekly leagues (`scheduleSettings.periodTypeId === 2`) list NBA *weeks* in
  `matchupPeriods`, not days. Week 1 = opening night to the first Sunday, then Mon–Sun.
- Your team: `teamId` in the URL, else the `SWID` cookie matched to `teams[].owners`.
- UI rule: build into ESPN's own page (its carousel, tables, columns) in ESPN's style. No floating panels.
- Matchups are numbered by NBA week. A league that starts late (e.g. in week 5) has
  empty 0–0 "UNDECIDED" matchups before that: skip them in records and standings.
- ESPN's matchup daily table repeats the selected day's points into the next column;
  the extension overwrites each cell with `pointsByScoringPeriod` from the API.
- L5 AVG = last 5 games played before today, from `kona_playercard` per-day stat lines
  (DNP days have no stat 42 and are skipped).
- Game counts (carousel, FantasyCast/box score tabs): at most one per starting slot per day.
  Past days count starters who actually played (from that day's stat lines), so they never
  move with current injury news. Today and ahead count players with a game who aren't
  OUT / IR / suspended; day-to-day players count but are flagged. Today locks in starters
  whose games have started. Days ahead fill the 10 starting slots by position eligibility, best projection first; players who can't fit are "would sit". Live games add the projection share for minutes not yet played. Backtest over Dec 7–15: projected per-game points matched actual (32.1 vs 32.3); team totals ran ~5% high because real lineups used fewer games than the best possible lineup.
- FantasyCast switches matchups without changing the URL, so the tabs read the two team
  names in the header on every pass.

## Injury return dates
Every page loads ESPN's NBA injury report (`site.api.espn.com/.../nba/injuries`, no cookies sent) once per 30 min. A player listed out (or IR / suspended) with an expected return date counts as out before that date, plays with a 45% chance on it and 75% after (the spec's numbers), in game counts, expected points, the simulation and the free-agent planner. Without a date he stays out all week. ESPN's dates are estimates (often the next re-evaluation), so treat them as a hint. In the planner a returning player shows his Net with "out, back Fri?" under it; one out all week shows "Out".

## Standings: playoff odds
ESPN's League Standings table is hidden and ours takes its place (ESPN's Season Stats table below is untouched). Each record is split into H2H (matchups) and Top 5 (the weekly bonus); a bye line and a playoff line mark the top 2 and top 6.

Playoff % and Bye % come from 10,000 simulated seasons (`src/season.js`, about half a second, run once per page load with a fixed seed so the numbers don't jitter on reload):
- **Weekly projections** (`src/weekProj.js`). For every week left, each team's expected points from today's roster, day by day: NBA schedule, best lineup by position, injuries and ESPN's return dates (the same model as the week views). IR players move to the bench and come back when healthy; a player out with no return date is assumed back in 21 days; a day-to-day tag lasts a week. Days more than a week ahead count at 92% for injuries nobody knows about yet. Proj/Wk is the average of these weeks.
- **Open roster spots** count as filled with a replacement-level player (22 points a game, about 3.5 games a week) from tomorrow on, so a team between a drop and an add isn't treated as a player short for the rest of the season.
- **Pulled toward the league average.** A roster's projected edge fades fast: replayed on weeks 5-8, a team's projected edge over the league from its roster at the start of a week carried about a third into the next week and very little beyond, and week-to-week scores themselves persisted only a little (r 0.28 one week apart, 0.21 two). So the odds use 35% of each team's edge for next week and 20% for the weeks after (Proj/Wk still shows the roster's own projection). This is what keeps a pickup, a streaming day or an injury tag from swinging the whole season: replaying this season's week 9 day by day with each day's rosters, the day-to-day movement in Playoff % roughly halved (one team had jumped from 29% to 54% overnight just by filling an empty roster spot).
- **The week in progress** starts from the points already scored, plus the expected rest of the week.
- **Spread.** Each simulated season gives every team a season-long factor (6% sd: strength that lasts) and each week its own swing (13% sd; 15% on the rest of the current week).
- **Results and seeds.** Each week: the head-to-head result, plus a bonus win for the top half of scores. Seeds go by wins, then head-to-head record among the tied teams, then points for (the league's H2H_RECORD tiebreaker). The byes are the seeds that skip round 1 of the bracket (6 teams: top 2).
- Hover a team's Playoff % for its chance at each final seed.

## Team page: lineup flags
For the day being viewed (today or later), the slot cell of ESPN's lineup table gets a coloured left edge and a small caption under the slot name (ESPN's text doesn't move): amber **HAS GAME** on a bench player whose team plays that day (and isn't out), red **NO GAME** on a starter whose team doesn't play, red **OUT** on a starter listed out. IR is left alone.

## Scoreboard: near the line
In the Top-5 race, teams within 50 points of the bonus line (either side) get an amber tint and edge.

## Scoreboard: future matchups
Pick a week that hasn't started in ESPN's Matchups dropdown. The Top-5 race becomes **Matchup N Projection**: every team's projected score (with a bar for the range), games expected to count, top-5 chance, chance to win its matchup, and **Availability** (who is out during the week and the healthy players most likely to miss games; hover it for the whole roster). Each team's empty "Top Performers" box in ESPN's matchup cards shows the same. It's 5,000 simulated weeks from today's rosters (`src/ahead.js`):
- **Injuries now.** A player listed out counts from ESPN's expected return date (45% to play that day, 75% for the week after); out with no date, back in 21 days. Day-to-day players play 75% of games for the next week. IR players come back the same way.
- **Risk of missing games** (`src/risk.js`). Healthy players miss more games the further ahead you look, because new injuries come: about 10% of games in the next week, 14% one to three weeks out, 16% two to four (this season's day lines, players 50%+ owned). Each player's rate is scaled by his own history: games missed this season, pulled toward a prior from last season's games played, then square-rooted (players who miss a lot miss more, but not 1:1). On this season's games that beat a flat rate (log-loss on games missed 0.402 → 0.390 one to three weeks out), and beat using either season alone. Absences come in spells: after a missed game he misses the next 68% of the time, so a team can lose a player for a whole week.
- **Lineups.** Each day, the players who play fill the starting slots by position, best projection first; an open slot gets a streamer (22 points) 8% of the time, since managers add players during the week. A team-level swing (18% a week out, 22% further) covers trades, pickups and form.
- **How well it does.** Replayed on weeks 5-8 from the rosters one and two weeks earlier (20 matchups each): average miss per team-week 129 and 131 points, against 132 and 139 for the old weekly projection, which also came in 76-84 points too low because it never expected streamers. It picked 12 of 20 winners one week out and 10 of 20 two weeks out, so treat the win chances as leanings: that far ahead, results are close to a coin flip. The risk model helps on single players more than on whole matchups. Small sample; worth redoing later in the season.
- The standings page's playoff odds use a simpler weekly projection (no per-player risk), with open spots filled and each team pulled toward the league average.

## Options page
Chrome's extension menu → Fantasy Helper → **Options** (or Details → Extension options). Saved in `chrome.storage.sync`; open ESPN tabs reload their data with the new settings as soon as you save.
- **Player overrides**, by name as ESPN spells it (accents and punctuation ignored):
  - *Points per game* replaces his projection everywhere: day totals, the simulation, the free-agent planner (where it also replaces recent form) and the player card. Tooltips show the basis as "your override".
  - *Play chance %* replaces the usual 97% (healthy) or 75% (day-to-day) in the expected points and is used as given in the simulation. A player listed out stays out.
  - *Rests on back-to-backs* caps his chance at 50% on the second night of a back-to-back (his NBA team played the day before).
- **Live refresh**: how often live matchup scores are fetched (30 s default; 1, 2 or 5 min).

Code: `options.html` + `src/options.js` (built to `dist/options.js`); `src/settings.js` holds the settings the model reads.

## When ESPN data fails
If a page's data can't be loaded (ESPN down, signed out, an API change), the extension adds nothing to that page and a slim amber line at the top of ESPN's main column says so, e.g. "Data unavailable: ESPN returned an error (503)…". Smaller failures get their own line and the rest keeps working: live score refresh (last scores stay up), rosters for some days, last-5 averages, win / top-5 odds, the pickup planner. A line clears when that part next loads; the error itself goes to the console. Code: `src/notice.js`.

## Player card: this week
Opening any player's card adds a **This Week** section under ESPN's Stats: one tile per NBA game he has in the current matchup week, with the day and opponent, **Proj** (his per-game projection: average of season and last-15 points per game, or your override; "Out" if he's listed out and not expected back by then) and **Final** (fantasy points scored; DNP if he didn't play; "Live" with points so far while the game is on). Finals above the projection are green, below it red. For a player on a fantasy team, each game played also says whether he was **Started** (the points counted) or on the **Bench** / **IR** that day, from that team's lineup for the day. Each game's projection starts from that per-game number and adjusts it for two things (hover **Proj** for the breakdown):
- **Missing teammates:** +0.18% per rotation minute missing, measured from the typical game (24 missing minutes, so a full rotation is about −4%). A rotation player averaged 15+ minutes over his last 15 days and played in the last 10. For a finished game, missing means he didn't play; for one to come, that he's listed out for that day.
- **Opponent:** fantasy points the opponent allowed per game over the last 60 days (the 200 most-owned players), relative to the league average and pulled halfway back to it, so roughly −6% to +7%. It takes one ~7 MB download per day, kept in the extension's local storage.

Both were tested on this season's games (about 3,400 player-games, each projected only from data before that day): together they cut the average miss from 9.67 to about 9.61 points. Single games are noisy, so it's a small gain. Home/away, back-to-backs and recent-minutes trends were tested too and didn't help, so they're left out. These adjustments are only in the card; the rest of the extension still uses the per-game number.

## Player card: depth chart
Opening any player's card (on any league page) adds a **Depth Chart** section under This Week: the player's NBA team, one row per position (PG–C), depth across (top 4, more if he's deeper). Each player appears once, at his highest-ranked spot. Each name shows his season fantasy average and who has him in this league: free agents in bold with a green FA, yours in blue, other managers' players greyed out. Injured players get O / DTD. Data: ESPN's public depth chart API (`sports.core.api.espn.com`, no cookies sent) joined with the league's `kona_player_info` view. Order is ESPN's, which can list an injured starter first.

## Refresh rates (live pages)
- Matchup scores: polled every 30 s (or as set on the options page: 1, 2 or 5 min), and each poll redraws the page (and reruns the simulation if anything changed).
- Today's rosters (live minutes, who has played): refetched every 60 s, or at the live refresh rate if that is slower.
- Simulation: reruns when either team's score changes, at most once a minute, so about once a minute while games are on and not at all when nothing is happening. 10,000 runs take well under a second in a worker.

## FantasyCast: win probability over the week
Under the margin chart (hidden with it): who is favoured from Monday to Sunday. Your team is favoured above the middle line (blue), the opponent below (orange), and the further from the middle the surer (100% at top and bottom). Every number shown is the favourite's chance with the team named, here and in the simulation summary line; hovering shows the odds at that moment. Code: `src/pages/winHistory.js` (data) and `src/inject/winLine.js` (chart).
- **Day points**: the start of the week and the end of each finished day are replayed with the simulation (4,000 runs) from that day's final scores and the rosters of the days after. Stored in localStorage (`efbh-wp|v1|league|season|pair`) for good; bump `VERSION` in winHistory.js after changing the simulation to redo them.
- **Live points**: each new result of the live simulation (about once a minute while scores move) is saved, so today's line fills in while the page is open and is kept for later visits.
- Replays use today's projections and injury list, except that a player who had already played by that day counts as healthy then, so a later injury doesn't leak into earlier odds. They are estimates of how the odds stood, not a record.


## Add Players: free-agent planner

`src/pages/freeAgents.js` (page), `src/pickups.js` (model), `src/inject/pickups.js` (the "This week" line).

- **On the page.** One line above ESPN's table: adds used today, the day a pickup would count from, open starting slots per remaining day (blue = open), and the best 3 pickups by Net. ESPN's own table gets a "This week" group: GAMES (his games left once a pickup counts; dark = would start for you, grey = would sit), DROP and NET (hover for the reasoning). Injured (out) players show "Out". The small line under Net says "claim, Thu" (waivers), "after tip-off" or "over 4-C limit".
- **Sort by Net.** Click the NET header to sort ESPN's own table by Net, best first, across all its pages (the 250 most-rostered free agents, so 5 pages); click it again, or any of ESPN's column headers, to go back to ESPN's sorting. Position and FA/waiver filters still work. How: `src/main/netSort.js` runs in ESPN's page (`dist/page.js`, manifest `"world": "MAIN"`) and, while the sort is on, changes each player-list request ESPN sends to ask for that page's players in Net order (`filterIds`), puts the response in that order, and reports the ranked list's length as the player count for the pagination. It leaves name searches and other requests alone. To make ESPN reload, the table goes to page 2 and back to 1 (ESPN ignores a click on the current page).
- **Recent form.** Streaming is about who is hot, so every player in the planner, yours and the free agents, is valued on recent form: fantasy points per game over the last 7 days if he played 3+ games in them, else the last 15 days (2+ games), else the last 30, else the usual projection (`recentForm` in `src/model.js`). Three bad games can make a good player the suggested drop: check the tooltip before dropping anyone.
- **When a pickup counts.** Today if today's games haven't started and you have adds left (`acquisitionSettings`: in this league 1 add per day); otherwise tomorrow. Adds already used come from `mTransactions2`. Waiver players count from 2 days out (`waiverHours` / 24 + 1): an approximation, ESPN's exact clear time is not read.
- **Net.** For each of the 250 most-owned free agents, the expected points your lineup gains over the rest of the week (same day-by-day lineup fill as the roster pages), after dropping whichever of your 4 cheapest players costs least. Open roster spot: no drop.
- **After tip-off.** When a move could still count today, the planner also tries making it after the first game starts, so the drop plays today and the pickup starts tomorrow; if that's worth more, the row says so.
- **Your team.** Found from `teamId` in the link, else by matching the SWID login cookie to team owners (braces ignored). Not signed in as a league member: no planner.
- When the week has no days left that a move can reach, the planner shows next week. Recomputed at most every 5 minutes; about 60 ms of work.

## License

MIT. See [LICENSE](LICENSE).
