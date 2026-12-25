# How it works

One computer in the warehouse does everything. It watches the cameras that are already there, keeps the
records, and serves the screens for phones and computers. Nothing has to leave the building; the
internet is only needed for WhatsApp, notices to phones and access from outside.

```
 cameras / recorder ──► watch ──► movements, presence, visible cartons ─┐
 phone or laptop as camera ──┘        (what was seen)                   │
                                                                        ▼
 bills (photo, PDF, WhatsApp) ──► work ──► bill lines to check ──►  Postgres  ◄── serve ◄── owner, staff
                                   │                                    ▲            (what people say
                                   └── compares, asks, learns, reports ─┘             and approve)
```

Three programs share one Postgres database, which is also the job queue:

| Program | Does | Database role |
| --- | --- | --- |
| `wi serve` | Screens, sign-in, every action of a person, live picture, WhatsApp door | `wi_app`: may call the stock functions, but only with a live sign-in |
| `wi watch` | Reads the cameras, follows people, notices cartons being carried, keeps proof | `wi_worker`: no right to touch stock, answers or sign-in |
| `wi work` | Reads bills, compares movements with records, plans questions, learns, sends notices | `wi_worker` |

`wi start` runs all three plus a private Postgres in one window. It is the whole product on one computer.

## Four layers that never mix

1. **Seen**: `movement`, `presence`, `visible_count`, `tag_sighting`. Written by cameras.
2. **Said**: `question`, `label_fact`. Written when a signed-in person answers.
3. **Approved**: `authorisation`. Written when a person with the right approves a step. Used once.
4. **Stock**: `ledger_tx`, `ledger_entry`, `balance`. Every posting needs an unused approval.

No code turns one layer into the next without the step in between, and the database enforces it: the
role of the camera and learning programs has no right to call the stock functions.

## From a picture to a question

1. **Small stream, all day.** `vision/stream.py` reads the light stream of each camera. If nothing moves,
   nothing more happens; quiet cameras cost almost nothing.
2. **People and cartons.** An RF-DETR model, fine-tuned on cartons, finds both. ByteTrack-style tracking
   gives every person a number for as long as they are in view. It is a number, not a name.
3. **Is this person carrying?** About three times a second the person is cut out and described by a frozen
   DINOv2 model; a small layer on top turns the description into a probability (`vision/carry.py`).
4. **A carry.** Looks are smoothed over time and cut into carries with a start, an end and a score.
   Crossing the line drawn across the door gives the direction (`vision/zones.py`).
5. **Several cameras, one movement.** `vision/fuse.py` joins what cameras saw at the same time.
6. **Proof.** The last ten minutes of full-quality video are kept in memory. Snapshot, film strip and clip
   are cut from it; older moments are fetched from the recorder.
7. **Matching.** `core/matching.py` looks for the open delivery, dispatch or scan that explains the
   movement. What stays unexplained becomes a case or a question, never an accusation.

## Stock

Double-entry book in pieces: what comes to one place leaves another. A carton with a label is one
thing with its own history; cartons without labels are counted per product and pack size. Mistakes are
reversed with a second entry, never erased. All events form one numbered chain in which each entry
contains the fingerprint of the one before; the daily report prints the last fingerprint as a seal.

## Bills

`documents/` takes the text layer of a PDF or reads a photo with RapidOCR on the computer itself, finds the
table, and checks the arithmetic. It repairs nothing quietly: a line that does not add up is shown next to
its place on the paper. A person confirms the bill. Goods are only added when a delivery was counted and
approved. A cloud model can help with poor photos if the owner enters a key; it is off by default.

## Learning

- **Tier 1, seconds:** the small layer of step 3 is fitted again on the owner's yes/no answers, held close
  to the factory version. It is tried on answers it has not seen. Only if it is clearly better does it run
  silently next to the old one, and only if it also wins there does it take over. The old one stays
  ready and comes back by itself if the new one does worse.
- **Tier 2, at night:** the carton finder is trained on picture parts that a person corrected, with the same
  kind of exam.
- Predictions are never used as labels. Every decision about a model is kept with its numbers.

## Where things are

| Folder | Holds |
| --- | --- |
| `server/wi/db/migrations` | Tables, rules and rights. Business rules live here |
| `server/wi/vision` | Cameras, tracking, carrying, proof, tags |
| `server/wi/core` | Matching, reports, search, notices, wording |
| `server/wi/documents`, `whatsapp`, `assistant` | Bills, messages, answers to questions |
| `server/wi/learning` | Questions, training, exams, decisions |
| `server/wi/api` | Web server |
| `server/wi/demo` | An invented godown with a month of life |
| `web` | The app (React, hand-written CSS); `web/dist` is the built version that ships |
