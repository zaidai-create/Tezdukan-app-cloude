# Running it in a warehouse

## Install

A computer with Ubuntu 24.04 (or Debian 13), 64 bit Intel or AMD, 16 GB of memory, connected by cable to the
same network as the recorder. Copy this folder to it, then:

```
sudo bash deploy/install.sh
```

It installs the database, the programs and three services, and prints the address and the setup code. Run it
again with a newer folder to update: it first makes a copy of the records. `--no-training` leaves out the
parts that let the carton finder learn on site (about 2 GB). `--remove` takes the programs away and leaves the
records.

This is checked on every change on a real Ubuntu computer (`.github/workflows/warehouse-start.yml`):
installing, a first film, stopping each program by force, the nightly copy, updating, removing.

## What runs

| Service | Does |
| --- | --- |
| `warehouse-web` | Screens and all actions. Port 8080 on the computer itself, 8443 for phones, 8081 for WhatsApp |
| `warehouse-watch` | The cameras |
| `warehouse-work` | Reading bills, comparing, messages, learning, daily report |
| `warehouse-backup.timer` | A copy of the records every night after 03:20 |

`sudo wi doctor` checks everything and says what to do. `journalctl -u warehouse-watch -n 50` shows what the
camera program said last. All of them start again by themselves after a power cut.

## Where things are

| | |
| --- | --- |
| Settings | `/etc/warehouse-intelligence/wi.env` |
| Clips, bills, models, copies | `/var/lib/warehouse-intelligence` |
| Records | PostgreSQL database `warehouse` |
| Programs | `/opt/warehouse-intelligence` |

The last ten minutes of full-quality video are only in memory. Clips of events are kept 120 days unless
somebody presses Keep. Older moments come from the recorder.

## Copies

`sudo wi backup` makes one now. A copy on the same disk does not help when the disk dies: copy the folder
`/var/lib/warehouse-intelligence/backups` to another computer or a USB disk every week. `sudo wi restore FILE`
brings one back.

## From outside

Use Tailscale (free for up to six people) on this computer and on the owner's phone. Do not open port 8080 or
8443 to the internet. Only the WhatsApp address (8081) may be reachable, because Meta has to call it.

## The first weeks

1. Day 1: cameras, the door line, names of the places. Print labels only for goods worth it.
2. First week: count the stock once and enter it. Answer the yes/no questions each evening. Expect wrong ones.
3. After about 100 answers the system starts to compare its own versions, and only uses a better one if your
   answers prove it.
4. Weekly: look at **To check**, copy the records, and see under **Cameras** whether one was blind.

Tell the people who work there that cameras are used, and what for.
