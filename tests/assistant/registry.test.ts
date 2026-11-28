import { test } from "node:test";
import assert from "node:assert/strict";
import { assistantTools, validateTool } from "../../src/lib/assistant/registry";
import { requiresConfirmation } from "../../src/lib/assistant/permissions";

test("every advertised function has a closed strict schema at every object boundary", () => {
  const names = assistantTools.map(tool => tool.name);
  assert.equal(new Set(names).size, names.length);
  function audit(node: unknown) {
    if (!node || typeof node !== "object") return;
    const value = node as Record<string,unknown>;
    if (value.type === "object") {
      assert.equal(value.additionalProperties,false);
      assert.deepEqual([...(value.required as string[] ?? [])].sort(),Object.keys(value.properties as object ?? {}).sort());
    }
    Object.values(value).forEach(audit);
  }
  assistantTools.forEach(tool => { assert.match(tool.name,/^(area|planner|map|classic|scenario)_/); audit(tool.parameters); });
  assert.throws(() => validateTool("shell",{}));
  assert.throws(() => validateTool("planner_inspect",{extra:true}));
  assert.throws(() => validateTool("map_find",{kind:"bin",skip:-1,limit:3}));
  assert.deepEqual(validateTool("map_find",{kind:"bin",skip:0,limit:5}),{kind:"bin",skip:0,limit:5});
});
test("external acquisition and removal require separate consent", () => {
  assert.equal(requiresConfirmation("area_acquire",{confirmed:true}),true);
  assert.equal(requiresConfirmation("area_select_cached",{}),false);
  assert.equal(requiresConfirmation("planner_brush",{action:"clear"}),true);
  assert.equal(requiresConfirmation("planner_layout",{action:"remove"}),true);
});

import { acquisitionRequested, comparisonRequest, standaloneGeneration } from "../../src/lib/assistant/workflows";
test("explicit acquisition intent can offer consent while a negative request remains cache-only", () => {
  assert.ok(acquisitionRequested("If missing, ask me first and acquire this rectangle."));
  assert.equal(acquisitionRequested("Show the rectangle. Do not acquire new observations."),false);
  assert.equal(acquisitionRequested("Locate Siam"),false);
  assert.ok(comparisonRequest("Compare budgets of 15000 and 30000 baht."));
  assert.equal(comparisonRequest("Compare my saved budgets"),false);
});

test("ordinary generation completes with its evaluation; requested follow-up work stays open", () => {
  assert.ok(standaloneGeneration("Generate the layout and explain its target status and total cost."));
  assert.equal(standaloneGeneration("Generate a plan and save it for my report"),false);
  assert.equal(standaloneGeneration("Change the site costs"),false);
});
