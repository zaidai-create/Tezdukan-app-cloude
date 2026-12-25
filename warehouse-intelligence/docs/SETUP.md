# Start

## Try it on your own computer (about 10 minutes)

1. Download the program: on the GitHub page press **Code**, then **Download ZIP**, and unpack it.
2. Open the folder `warehouse-intelligence`.
   - **Windows:** double-click `START-WINDOWS.bat`. If a blue window says "Windows protected your PC", press
     *More info*, then *Run anyway*.
   - **Mac (Apple chip) or Linux:** open a terminal in the folder and type `./start.sh`.
3. The first time it fetches about 550 MB. Afterwards it starts in a few seconds.
4. The browser opens. Give the godown a name and choose a PIN.
5. Press **Connect a camera** and choose one of four ways:

| Way | Good for |
| --- | --- |
| This computer | A laptop with a webcam. Quickest way to show it to somebody |
| A phone | Scan the code with any Android phone in the same Wi-Fi. The phone warns that it does not know this computer: press *Advanced*, then *Proceed* |
| CCTV recorder | Dahua and most others. Needs the recorder's address, user name and password |
| A film | A recording from the DMSS app. It is played as if it happened now |

6. Draw the line across the door, and say on which side is the inside.
7. Carry a carton through the door. The screen shows it at once, and a few seconds later it is written down.

Keep the window open while you use it. Everything stays on this computer, in the folder that the window names.

## What to show somebody

1. Walk out with **empty hands**: nothing is recorded as goods.
2. Walk out with a **carton**: "Goods went out without a dispatch" appears, with the clip.
3. Press **Goods out**, choose the product and approve. The open question closes by itself.
4. Answer a few **Yes or no** questions. Under **Learning** you see what it makes of them.

Best results: the camera at about 2.5 to 3 metres, looking at the door from inside, people at least a quarter of
the picture high, light on.

## If something does not work

| You see | Do |
| --- | --- |
| The window closes at once | Start it again and read the last lines. Files called `*.log` are in the folder `logs` |
| The phone cannot open the page | Phone and computer must be in the same Wi-Fi. If Windows asks about the firewall, tick both boxes and press *Allow* |
| The phone shows no picture | Allow the camera when the browser asks. Use Chrome |
| "The recorder does not answer" | Use the address the DMSS app shows, and a user that may see all cameras |

## In a real warehouse

A used office computer (for example with an Intel i5 of the 10th generation) with 16 GB of memory runs it day
and night. See `deploy/` for the installation as a service.
