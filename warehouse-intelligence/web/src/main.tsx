import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/noto-naskh-arabic/wght.css";
import "./style.css";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
