Español: [exercise-catalog-gaps.es.md](exercise-catalog-gaps.es.md)

# Exercise catalog gaps

Comparison of the 195 public exercises of [exercise-catalog.md](exercise-catalog.md) with open datasets, for issue 192. Consulted on 2026-12-26.

No data, text or image from these sources is in the repository. Nothing here is imported until the sources ADR (issue 188) is accepted.

## Sources

| Source | Size | Licence | Use proposed |
| --- | --- | --- | --- |
| [free-exercise-db](https://github.com/yuhonas/free-exercise-db), commit `a304abf` | 897 exercises | Unlicense (public domain) for the data. Image rights are not clear | Fields yes, images no |
| [wger](https://wger.de/api/v2/exerciseinfo/) | 989 records | Per record: CC BY SA 4 (831), CC BY SA 3 (132), CC0 (26) | Reference only, CC0 records could be copied |
| [Compendium of Physical Activities 2024](https://pacompendium.com/) | MET values | Article under CC BY NC ND | Consult only |

## How the comparison was made

* English names only, ignoring case, hyphens and plurals
* Same words means a match. Close means at least 60 percent of the words in common
* It is approximate: another spelling counts as missing, and a close name may be another movement

| Dataset | Same name | Close name | Not found |
| --- | --- | --- | --- |
| free-exercise-db | 52 | 38 | 105 |
| wger | 72 | 44 | 79 |

## Aerobic work

| Activity | In our catalog | Gap |
| --- | --- | --- |
| Walk | `walk` | Incline treadmill walk, hike, loaded march |
| Run | `easy-run-zone-2`, `long-run`, `recovery-run`, `tempo-run`, `fartlek`, `hill-repeats`, `interval-run-400m` | None |
| Bike | `stationary-bike`, `assault-bike` | Outdoor cycling |
| Swim | `swim-easy` | None for now, strokes and drills only if a coach prescribes them |
| Rowing | `rowing-machine` | None |
| Elliptical | Nothing | Elliptical |
| Other machines | Nothing | Stair climber, ski machine |

## By category

| Category | Ours | What the comparison shows |
| --- | --- | --- |
| strength | 82 | No wrist curl of any kind |
| plyometric | 18 | No gap proposed |
| sprint | 22 | Mostly drills and distances of our own, the datasets add little |
| core | 21 | No gap proposed |
| mobility | 28 | No gap proposed |
| neck | 7 | Ours covers more than the datasets by name |
| conditioning | 17 | The aerobic gaps above |

## Proposed exercises

We write our own names and descriptions in both languages. The sources only confirm that the movement is common.

| Slug | Category | Seen in | Licence of the record seen |
| --- | --- | --- | --- |
| `elliptical` | conditioning | both | Unlicense, CC BY SA 4 |
| `outdoor-cycling` | conditioning | both | Unlicense, CC0 |
| `stair-climber` | conditioning | both | Unlicense, CC BY SA 4 |
| `ski-machine` | conditioning | wger | CC BY SA 4 |
| `incline-treadmill-walk` | conditioning | free-exercise-db, as treadmill walk | Unlicense |
| `hike` | conditioning | free-exercise-db | Unlicense |
| `loaded-march` | conditioning | free-exercise-db, as rucking | Unlicense |
| `wrist-curl` | strength | free-exercise-db | Unlicense |
| `reverse-wrist-curl` | strength | free-exercise-db | Unlicense |

## Proposed fields

| Field | Source | Note |
| --- | --- | --- |
| Secondary muscles | Our review, with free-exercise-db as a hint (625 records have them) | Its muscle names need mapping to our identifiers |
| Level | Our review, with free-exercise-db as a hint | It is an opinion, the app must not present it as advice |
| Movement pattern | Our own | Neither source has it as such. free-exercise-db only has force and mechanic |

* Each imported value keeps source, version, licence and date consulted
* MET values wait for the ADR. They would also need body weight, which is health data

## Next steps

* Accept the sources ADR (issue 188)
* Open one issue for the migration with the approved exercises
* Decide the fields in a separate issue, since they change the schema
* Long aerobic sessions are issue 193: when this report was written a set stopped at 2000 m and 3600 seconds
