// Lets the tests import the site's own files unchanged: the site writes imports such as
// "@/lib/binanceCookie" (alias of ./src), without file extension.
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
