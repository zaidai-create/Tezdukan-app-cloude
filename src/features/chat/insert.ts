"use client";

import { createContext, useContext } from "react";

/** Puts a text into the message box of the chat around it, to look over and send. */
export const InsertText = createContext<(text: string) => void>(() => undefined);

export const useInsertText = () => useContext(InsertText);
