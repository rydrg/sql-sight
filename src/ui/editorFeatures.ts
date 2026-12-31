/**
 * The Monaco features the app uses, on top of the bare editor API. The bare API has no
 * suggestion list: an action that is not imported here does nothing, without an error.
 * tests/ui/editorActions.test.ts checks that every action the menus call is really in this set.
 */
import "monaco-editor/languages/definitions/sql/register";
import "monaco-editor/editor/contrib/suggest/browser/suggestController";
