# Mechanical rule ledger v1

No controlled King observations are claimed. A = adopted prior art, P = project decision. References are the selected excerpts in [mechanical evidence](../research/mechanical-evidence.md). All rules are provisional with respect to King parity.

| ID | Basis | Selected behavior |
|---|---|---|
| M01 | A: Match3 Lab ADR | Orthogonal adjacent swap costs one move only if it creates a match or activates a special. Invalid swaps do not consume RNG. |
| M02 | A/P: Match3 Lab ADR plus square extension | Three clears, four creates perpendicular stripe, five or more creates bomb, intersecting runs create wrapped, square creates fish. |
| M03 | A/P: MatchFinder.cs | Union intersecting maximal runs and squares. One special per group, priority bomb, wrapped, stripe, fish. |
| M04 | A/P: Match3 Lab ADR | Anchor destination, source, intersection, then row-major eligible cell. |
| S01 | A/P: classic controls per King Controls/Color Bomb docs; Tap & Swipe limited variant noted; user decision | A single tap/click arms or selects a candy and never activates it. Normal special + normal swap requires a resulting match; two specials combine; Color Bomb + non-licorice regular targets the regular candy's color. |
| S02 | A/P: Match3 Lab ADR | Use combination table below. |
| S03 | P | Wrapped clears 3x3 twice, second at settled position after gravity. |
| S04 | P | Fish target objective cells, then blockers, then normal candy. Seeded ties. Retarget destroyed targets. |
| S05 | A/P: Match3 Lab ADR | Protect newly created specials in current wave. Existing specials activate at most once per wave. |
| B01 | A/P: Match3 Lab ADR | Jelly loses layer on occupant removal or direct hit. Frosting loses layer on adjacent match or direct hit. Overlay protects occupant on first hit. Deduplicate per effect, not across effects. |
| B02 | P | Chocolate spreads once per completed command without chocolate removal attributable to that command. Licorice stops stripe rays and is movable. |
| G01 | A/P: Cocos BoardPhysics.ts; project gravity correction; Candy Crush level 2 observation (1:40.2–1:41.0) | Directed acyclic transport. Campaign topology emits vertical one-row edges only; `planTransport` adds a bounded diagonal fallback that fills an empty pocket with no straight-down source from an adjacent upper candy whose own downward path is blocked (destination scan row-major). Vertical supply/dispenser spawn always wins. Competing-source side is deterministic/provisional. Explicit diagonal/portal edges remain allowed topology data, never auto-generated. Reserve source and destination. |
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

Fish combinations and wrapped timing are project decisions, not verified King rules. Fish select targets at execution against the current board. Combination fish reserve distinct target cells and skip an impact if no eligible unreserved target remains. Stripe-fish uses the partner orientation. Wrapped-fish converts an eligible ordinary unoverlaid candy into a wrapped candy and uses its normal two-stage lifecycle; other targets receive an immediate 3x3 blast. These fallback semantics are provisional. Bomb tapped without a partner targets the most common eligible color, ties in configured color order.

## Scheduling

At each integer logical timestamp process due effects, then transport arrivals, then match detection, then transport planning, then input commands, then terminal evaluation. Within a phase use monotonically increasing sequence IDs. Newly scheduled same-time earlier-phase work restarts phase selection. Require finite work per timestamp and fail explicitly on budget exhaustion. Commands rejected for stale identities or unavailable cells cost nothing. Presentation cannot advance domain time. This priority is a project decision.

## Scope

First playable milestone implements normal matches, swaps, cascades, gravity, move budget and a collect-color objective. Specials, blockers, portals and concurrent input follow as separate increments. No claim of parity until independently verified.
