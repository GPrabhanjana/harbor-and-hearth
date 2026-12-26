import "./styles";
import { createRoot } from "react-dom/client";
import GameClient from "./game-client";

createRoot(document.getElementById("root")!).render(<GameClient />);
