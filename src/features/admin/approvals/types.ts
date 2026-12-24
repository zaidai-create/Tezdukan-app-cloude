export type DocumentViews = {
  cnic: string;
  ntn: string | null;
  strn: string | null;
  /** Links that stop working after minutes; null when a file could not be signed. */
  front: string | null;
  back: string | null;
  place: string | null;
};
