import { lazy } from "react";

/** Each screen except Home is its own file, downloaded the first time it is needed.
 *  The PDF engine (the biggest part of the app) therefore only loads when you open a book. */
export const loadLibrary = () => import("../pages/Library");
export const loadBookDetail = () => import("../pages/BookDetail");
export const loadShelf = () => import("../pages/Shelf");
export const loadSettings = () => import("../pages/Settings");
export const loadNotes = () => import("../pages/Notes");
export const loadReader = () => import("../pages/Reader");

export const LibraryPage = lazy(() => loadLibrary().then((m) => ({ default: m.LibraryPage })));
export const BookDetailPage = lazy(() => loadBookDetail().then((m) => ({ default: m.BookDetailPage })));
export const SettingsPage = lazy(() => loadSettings().then((m) => ({ default: m.SettingsPage })));
export const NotesPage = lazy(() => loadNotes().then((m) => ({ default: m.NotesPage })));
export const ReaderPage = lazy(() => loadReader().then((m) => ({ default: m.ReaderPage })));
export const ShelfPage = lazy(() => loadShelf().then((m) => ({ default: m.ShelfPage })));
