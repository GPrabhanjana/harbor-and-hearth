import "./styles";
import { createRoot } from "react-dom/client";
import { BoardShowcase } from "./game-client";

createRoot(document.getElementById("root")!).render(<BoardShowcase />);
