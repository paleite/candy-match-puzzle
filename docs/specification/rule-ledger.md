# Mechanical rule ledger v1

No controlled King observations are claimed. A = adopted prior art, P = project decision. References are the selected excerpts in [mechanical evidence](../research/mechanical-evidence.md). All rules are provisional with respect to King parity.

| ID | Basis | Selected behavior |
|---|---|---|
| M01 | A: Match3 Lab ADR | Orthogonal adjacent swap costs one move only if it creates a match or activates a special. Invalid swaps do not consume RNG. |
| M02 | A/P: Match3 Lab ADR plus square extension; Fandom Striped Candy (corroborated wording, contradictory historical guides) | Three clears, four creates perpendicular stripe, five or more creates bomb, intersecting runs create wrapped, square creates fish. Horizontal four creates vertical stripe and vertical four creates horizontal stripe (matched-line contract; swipe-direction guides conflict, unresolved). |
| M03 | A/P: MatchFinder.cs | Union intersecting maximal runs and squares. One special per group, priority bomb, wrapped, stripe, fish. |
| M04 | A/P: Match3 Lab ADR | Anchor destination, source, intersection, then row-major eligible cell; ineligible/anchor overlay-reserved cells are skipped. Deferred formations retain preferred anchors by originating occupant ID and resolve them against the later settled board, not by stale cell index. Cascade top-left bias is provisional implementation behavior, not verified King behavior. |
| S01 | A/P: classic controls per King Controls/Color Bomb docs; King Fish help 25385670407709 (documented Fish activation); Tap & Swipe limited variant noted; user decision | A single tap/click arms or selects a candy and never activates it. Validation and execution classify matches against the same moving-filtered board snapshot. Normal special + normal swap requires a resulting match; a special activates only when its swapped destination belongs to a resulting match. Matched Striped/Wrapped/Fish specials are classified and consumed in the match wave rather than pre-activated before formation classification. Two specials combine. Color Bomb + non-licorice regular targets the regular candy's color without requiring a match; Color Bomb/Fish explicit targeting precedence remains provisional. Fish swapped with an adjacent ordinary non-licorice, non-armed, non-overlay candy activates without requiring a match. Licorice swaps are allowed only when the swap creates a match; Color Bomb + licorice is rejected. |
| S02 | A/P: Match3 Lab ADR; modern community reports Fish+Stripe and Fish+Wrapped conflict | Use combination table below. Fish+Stripe and Fish+Wrapped remain provisional project behavior pending a controlled recording. |
| S03 | P; Fandom Wrapped Candy / King Community (corroborated observation) | Wrapped clears 3x3 twice; the second blast waits until the armed wrapped occupant is no longer moving or settling after transport, including multi-cell, diagonal and portal paths. |
| S04 | P | Fish target objective cells, then blockers, then normal candy. Seeded ties. Retarget destroyed targets. |
| S05 | A/P: Match3 Lab ADR | Protect newly created specials in current wave, including through delayed effects. Existing specials activate at most once per wave. Independent subsequent waves do not inherit protection or activation dedup. |
| B01 | A/P: Match3 Lab ADR; provisional layer interaction | Jelly loses one layer per direct hit. Frosting loses one layer per direct or adjacent match/effect hit, deduplicated within one effect. Overlay layers absorb direct hits before the occupant is removed; each direct hit still decrements jelly/frosting on the cell. Adjacent match hits clear licorice and decrement frosting/chocolate only, not jelly or overlay. Deduplicate per effect, not across effects or independent match groups. |
| B02 | P; King Blockers help 360000754717 and Fandom Liquorice Swirl (documented movement/blast, corroborated swap observation) | Chocolate spreads once per completed command only when no pending effect, deferred match, or pending arrival destination still carries that command's cause; unrelated moving candies elsewhere do not delay it. Licorice is movable by transport, is not matched as a color candy, can be swapped with candies on a match-making swap (not Color Bomb), stops stripe rays, is excluded from Color Bomb color targets and is cleared by direct hits or adjacent matches. |
| G01 | A/P: Cocos BoardPhysics.ts; project gravity correction; Candy Crush level 2 observation (1:40.2–1:41.0) | Directed acyclic transport. Campaign topology emits vertical one-row edges only; `planTransport` adds a bounded diagonal fallback that fills an empty pocket with no straight-down source from an adjacent upper candy whose own downward path is blocked (destination scan row-major). Vertical supply/dispenser spawn always wins, including over explicit diagonal edges. Competing-source side is deterministic/provisional. Explicit diagonal/portal edges remain allowed topology data, never auto-generated. Shared destination contract `canReceiveCandy`: playable, empty, no frosting/chocolate; overlay is allowed as a destination because it locks the arriving occupant. Sources require a non-moving, non-overlay occupant. Overlay cells block vertical supply paths. Reserve source and destination. |
| G02 | P | Portal is an explicit transport edge. Destination reservation prevents competing arrivals. Defer portals until core gravity works. |
| C01 | P: Water Sort architecture | Accept only settled occupant identities at expected cells. Independent swaps may overlap. |
| C02 | P | Moving occupant is logically at reserved destination. Blast cancels its pending arrival. |
| C03 | P | Stop accepting moves at zero budget or satisfied objectives. Resolve pending work, then win before loss. |
| R01 | A/P: Match3 Lab ADR | At quiescent deadlock shuffle eligible normal candies up to 100 times, preserving blockers and specials. Explicit failure if exhausted. |
| R02 | P: Cake Slice RNG | Seeded Mulberry32, configured weighted independent refill, no hidden adjustment. |

## Combination table

All combinations use swap destination as anchor. Stripe orientation does not change combination family. Bomb conversion uses the partner color. Converted specials activate in row-major order. Alternate stripe orientations for bomb plus stripe.

| Pair | Effect |
|---|---|
| Stripe + stripe | Row and column |
| Stripe + wrapped | Three rows and three columns |
| Stripe + bomb | Convert partner color to stripes |
| Stripe + fish | Three targeted stripe effects |
| Wrapped + wrapped | Two 5x5 blasts |
| Wrapped + bomb | Convert partner color to wrapped |
| Wrapped + fish | Three targeted wrapped effects |
| Bomb + bomb | Hit all playable cells |
| Bomb + fish | Convert partner color to fish |
| Fish + fish | Three targeted hits |

Fish combinations and wrapped timing are project decisions, not verified King rules; modern community reports (2025) say Fish+Stripe and Fish+Wrapped no longer work, conflicting with the project table. Fish select targets at execution against the current board. Combination fish reserve distinct target cells and skip an impact if no eligible unreserved target remains. Stripe-fish uses the partner orientation. Wrapped-fish converts an eligible ordinary unoverlaid candy into a wrapped candy and uses its normal two-stage lifecycle; other targets receive an immediate 3x3 blast. These fallback semantics are provisional. Bomb tapped without a partner targets the most common eligible color, ties in configured color order. Color Bomb + Stripe converts eligible same-color candies (including existing specials and overlay-locked ordinary candies, excluding armed/licorice/bomb occupants and the two partners) to alternating horizontal/vertical stripes in row-major order from top-left.

## Scheduling

At each integer logical timestamp process due effects, then transport arrivals, then match detection, then transport planning, then input commands, then terminal evaluation. Within a phase use monotonically increasing sequence IDs. Newly scheduled same-time earlier-phase work restarts phase selection. Require finite work per timestamp and fail explicitly on budget exhaustion. Commands rejected for stale identities or unavailable cells cost nothing. Presentation cannot advance domain time. This priority is a project decision. An arrival removes the occupant from `moving` and places it in `settling`; only transport settles eligibility and schedules a post-transport match when arrivals occurred. Match detection excludes moving/settling occupants, partitions candidate groups into ready and deferred groups, resolves ready groups immediately, and defers only a group whose formation is causally affected by a committed same-color pending arrival. Causal dependency follows actual future transport reachability under the current topology and blockers, including explicit diagonal and portal paths, rather than a geometric bounding region. A deferred match event carries its originating causes and preferred occupant IDs through retry and post-transport scheduling; pending deferred causes keep the commanding chocolate completion pending.

## Scope

First playable milestone implements normal matches, swaps, cascades, gravity, move budget and a collect-color objective. Specials, blockers, portals and concurrent input follow as separate increments. No claim of parity until independently verified.
