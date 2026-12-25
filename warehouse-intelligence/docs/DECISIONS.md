# Decisions, and what else was looked at

Sources and prices were looked up in December 2026.

## One computer in the warehouse, not a cloud service

Six or seven cameras send several megabits a second around the clock. Sending that to a cloud needs an
internet line few godowns have, and a graphics card rented by the hour costs more in a month than a used
office computer costs once. So everything runs on one small computer on site, and works when the internet
or the power was gone. A thin hub for several branches can come later; each site keeps its own records.

Tried and rejected: cloud video analysis (cost, bandwidth, privacy), a Raspberry Pi (too slow for this
model), Dahua's own analytics (finds people and vehicles only, no cartons).

## Python with Postgres, and a web app instead of phone apps

The models, video tools and bill reading are at home in Python. Postgres holds the records, enforces the
stock rules, and is the job queue; there is no second system to look after. It needs no extension, so any
Postgres 16 works, also the one that `wi start` brings along. The screens are a web app that a phone can
put on its home screen: one version for all phones and computers, no store, no updates to install.

## Models

| Need | Chosen | Also measured or looked at |
| --- | --- | --- |
| Find people and cartons | RF-DETR Nano (Apache-2.0), fine-tuned | D-FINE N/S/M: ready-made versions found 12 to 14 % of the shelf cartons. YOLO26/11 and YOLOE: AGPL. YOLO-World: GPL |
| Is this person carrying? | Frozen DINOv2-S (Apache-2.0) and one small layer | Distance between person and carton boxes: no better than a coin toss (area under the curve 0.49 to 0.53). Training a whole action model: needs far more video than exists |
| Read bills | RapidOCR (Apache-2.0) on site | Cloud models read poor photos better but cost per page and send the bill away: optional |
| Labels | AprilTag and QR code on one sticker | QR alone needs two to three times as many pixels as an AprilTag of the same size |

The small layer is the reason learning is quick and safe: it is fitted in seconds, a handful of answers moves
it a little, and going back to an older one is changing one row.

RF-DETR was fine-tuned twice, with and without part of a synthetic building, and the two were averaged. The
share (half and half) was chosen on the same test pictures it is reported on; see RESULTS.md.

## Asking instead of guessing

A model that was trained elsewhere is wrong more often in a new godown. Until the owner's answers prove
that it is right in at least 95 % of cases, nothing is decided without a person. Questions are chosen so that
few answers teach much: movements that matter, movements the model is unsure of, new kinds, and a few it is
sure of, as a check.

## Stock only through approvals

The camera and learning programs run under a database role that has no right to call a stock function. This is
checked by tests. The reason is not only safety against mistakes in the code: an owner must be able to say
who approved each change.

## PIN instead of password

Staff in a godown share phones and have oily hands. A PIN is checked inside the database, stored with
PBKDF2 and a random salt, and every wrong try makes the next one wait longer (30 seconds up to 15 minutes).
Owners need six digits.

## WhatsApp through the official door

Unofficial libraries get numbers banned. The official Cloud API needs its own number and is charged above a
free monthly allowance, so messages have a hard budget, questions are bundled, and app notices come first.
Meta's rules forbid training shared models on the messages; each site learns only from its own.

## Pakistan first

The first godowns are small, full and untidy. There are no racks, no fixed places and rarely a label. So
nothing has to be set up before it is useful: one camera at the door, a line across it, and approved
dispatches. Places, labels and the plan can follow. The app is in English, with short words.

## Films for tests and for the demo

Real recordings of people at work were not ours to publish. The demo shows a computer-made godown,
built for this product, with invented brands. It says so everywhere. The boxes over the people are the
real output of the real models.
