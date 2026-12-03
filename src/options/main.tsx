import { render } from "preact";
import { t } from "../core/i18n";
import { App } from "./App";

document.title = t("appName");
document.documentElement.lang = chrome.i18n.getUILanguage();
render(<App />, document.getElementById("root")!);
