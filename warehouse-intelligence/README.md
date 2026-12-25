# Warehouse Intelligence

Watches a godown through the cameras that are already there, reads the bills that suppliers send, and keeps a
verified record of every carton and piece. When goods go out without a dispatch it says so at once, with the
clip. When it is not sure it asks the owner a yes/no question, and learns from the answer.

It never accuses anyone, never changes stock by itself, and never shows a figure that was not measured.

## Try it

`START-WINDOWS.bat` on Windows, `./start.sh` on a Mac with Apple chip or on Linux. It fetches what it needs,
opens the browser, and takes the computer's own camera, a phone, a CCTV recorder or a film as camera.
See [docs/SETUP.md](docs/SETUP.md).

For the computer that stays in the warehouse: `sudo bash deploy/install.sh` on Ubuntu 24.04.

## Read

| | |
| --- | --- |
| [How it works](docs/ARCHITECTURE.md) | From a picture to a question, and why seeing never changes stock |
| [Limits](docs/LIMITS.md) | What cameras cannot do, and what to do instead. Read before promising anything |
| [Results](docs/RESULTS.md) | What was measured, on which data |
| [Decisions](docs/DECISIONS.md) | What was chosen, and what was not |

## Where it stands

Working and tested: live cameras, noticing who carries and in which direction, proof clips, deliveries and
dispatches with approval, stock in cartons and pieces, labels, bill reading, payments, cases, daily reports,
the assistant, yes/no questions with learning on site, one-click start on Windows, Mac and Linux, installer.

Not yet: a test in a real godown, real supplier bills, WhatsApp with a real Meta account, scan screens for
workers. The product is made for Pakistan first; the app is in English.

This is a separate product. It only shares a repository with TezDukan.
