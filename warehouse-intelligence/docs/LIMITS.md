# What it cannot do, and what to do instead

Read this before buying or promising anything.

## Seeing

| It cannot | Because | Instead |
| --- | --- | --- |
| Tell two identical cartons apart by sight | They look the same to any camera | A printed label per carton. Without labels, cartons are counted per product |
| Read a label from across the hall | A label needs about 30 to 40 pixels in the picture. With a usual 4-megapixel 2.8 mm camera, a 10 cm label is readable up to roughly 3 to 4 m (calculated, not yet measured on site) | Scan with a phone when it matters; larger labels; one camera close to the door |
| See single pieces being taken out of a carton | Too small, often hidden by hands and body | Record opening and taking on the phone; the system notices opened cartons without a record and asks for small counts |
| See behind heaps and in dark corners | No camera does | Doors and aisles first. The system lists what no camera covers |
| Say how many cartons are inside a heap | Only the front is visible | Counts by people. Visible cartons are only used to notice change |
| Know who somebody is | No face recognition, by choice | Sign-in on the phone, or a badge somebody agreed to wear |
| Judge very small people | Under about 70 pixels tall in the small stream most carries are missed (see RESULTS.md) | Hang or choose the camera so that people at the door are at least a quarter of the picture height |

A camera sees that something was carried. It does not know what was inside or why. So the system says
what was seen and which record is missing, and a person decides.

## Bills

- Printed and computer-made bills are read well in tests. **No real supplier bill has been tested yet.**
- Handwritten bills and bills in Urdu cannot be relied on. The owner types the lines next to the picture.
- A bill never adds stock.

## Learning

- No accuracy figure exists for your godown until your own answers have been collected. The numbers in
  RESULTS.md come from computer-made films and a few real photos.
- In the first weeks it asks more. It may only decide alone where your answers prove at least 95 % right.

## WhatsApp

- Works through Meta's official Cloud API, with a number of its own. From October 2026 each number has
  1,000 free service messages a month; after that Meta charges per message. Questions are therefore
  bundled, and the app's own notices are free.
- Tested against a stand-in, not yet with a real Meta account.
- It cannot read a normal personal WhatsApp chat. Bills are forwarded to the number or shared to the app.

## Computers

| Computer | Works |
| --- | --- |
| Windows 10/11 (Intel or AMD, 64 bit) | Yes |
| Linux (64 bit, Intel or AMD) | Yes |
| Mac with Apple chip, macOS 15 or later | Yes |
| Older Macs with Intel chip, Windows on ARM, phones and tablets | No, but any phone can show the screens and be a camera |

How many cameras one computer can follow depends on its speed; `wi start` measures it and says so.
Cameras in which nobody moves cost almost nothing.

## Law

Tell the staff that cameras are used and what for. Pakistan had no comprehensive data-protection act in
force as of September 2026, but the constitution protects privacy, and other countries have strict rules.
This is not legal advice.
