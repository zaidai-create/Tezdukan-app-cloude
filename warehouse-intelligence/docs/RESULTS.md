# What was measured, on what, and what it does not prove

There is **no accuracy figure for a real godown yet**. Everything below comes from computer-made video with
exact truth, from everyday photos, and from bills made by a computer. The product collects its own figures on
site: under **Learning** it shows how often it was right compared with the owner's answers, and how many
answers that is based on.

Computer used: cloud machine with 4 Xeon cores, no graphics card. Pictures as cameras send them in their small
stream: 704 × 396, hard compressed.

## Finding people and cartons

RF-DETR Nano, fine-tuned. AP50 is the usual measure for finders (1 is perfect); *found* is the share of real
objects found, *right* the share of its finds that are real.

| Test pictures | Objects | AP50 | Found | Right |
| --- | --- | --- | --- | --- |
| People, synthetic CCTV | 450 | 0.91 | 0.89 | 0.98 |
| Cartons on shelves and heaps, synthetic CCTV, whole small picture | 21,713 | 0.58 | 0.65 | 0.48 |
| Cartons being carried, synthetic CCTV | 133 | | 0.70 | |
| Cartons in everyday photos it never saw | 446 | 0.73 | 0.83 | |
| Cartons, full-quality picture looked at in six parts (the counting of heaps) | 5,027 | 0.59 | 0.53 | 0.76 |

Read with care:

- Most synthetic test pictures show parts of the same synthetic building that one half of the shipped model
  learned from. The half that had never seen the building reached 0.46 on shelf cartons, 0.90 on people.
- How the two halves were mixed was chosen on these same test pictures.
- Ready-made models without our training found 12 to 14 % of the shelf cartons.

Counting heaps: the number of visible cartons moves with the real number (correlation 0.91), but about a third
is not seen. It is used to notice change, never as a count.

## Who is carrying?

One look at one person, judged on halls the head had not learned from (AUC: 1 is perfect, 0.5 is guessing):

| Test pictures | AUC | Carriers found | False alarms |
| --- | --- | --- | --- |
| Synthetic warehouse, 4,379 looks, 860 of them carrying | 0.91 | 0.66 | 0.03 |
| Real everyday photos, people 100 px tall, 28 carry, 940 do not | 0.80 | 0.43 | 0.07 |

Whole walks, where many looks count together: 55 minutes of synthetic video, 24 scenes, 10 cameras each. 23 of
24 scenes were noticed by at least one camera, 149 of 198 clear camera views, with 4 false alarms. Size matters
most: people under 45 pixels tall in the small stream were never noticed, 70 to 100 pixels in half of the
views, 130 and more in 94 of 100.

## Labels

1,350 test pictures with 1,625 labels in different sizes, angles and light: 1,336 read, **none read wrong**.
Reading distance with a real camera has not been measured.

## Bills

All bills are computer-made, some of them printed, crumpled, tilted and photographed by simulation. **No real
supplier bill has been tested.**

| Bills | Lines right |
| --- | --- |
| Five layouts the reader was built on, as PDF (60 bills) and photo (20 bills) | all |
| Four new layouts, first try, PDF | 280 of 565: two layouts perfect, two not read at all |
| The same after the faults were fixed | all |
| New layouts as photo, after the fixes | 209 of 211 |

One photo takes 2 to 4 seconds.

## Questions to the assistant

Sentences written by us, not by real users. First try on sentences it had not seen: 54 of 73, later 68 of 83.
Of the last 15 misses, 7 were "I did not understand" and 8 answered a neighbouring question.

## Speed

`wi bench` measures each computer. On the machine above: about 12 pictures a second with one worker of two
threads, 80 ms a picture. A quiet camera costs almost nothing. A full load test with seven cameras on the
kind of computer we recommend is still to be done.

From the moment somebody walked through the picture to the report on the screen: about 10 seconds on ordinary
Windows, Mac and Linux computers (GitHub's test machines), including the wait to see that the carry is over.
