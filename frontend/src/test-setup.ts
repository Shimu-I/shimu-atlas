import "@testing-library/jest-dom/vitest";

// jsdom does not implement <dialog> modal methods.
HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };

import { beforeEach } from "vitest";
import { clearCache } from "./lib/cache";
beforeEach(() => clearCache());
