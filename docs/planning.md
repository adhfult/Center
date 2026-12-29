# Planning work in Center

## Start with the task

In **New task**, select a saved skill, an archived copy or a version attached to an existing task. If the same name has different contents, **Compare other versions** shows each source, tool list, tests and permission differences. The task freezes the selected copies. Changes to the library affect future tasks.

Use **Add skill** for more than one skill. Each name can appear once and each skill gets its own numbered requirements. Identically worded requirements on different skills keep their own test bindings. Changing skill selection clears tool grants for review. Center offers the combined list of tools and permissions for the selected skills. A request still needs grants from both the task and the exact skill used.

## Coordinate existing tasks

1. On **Task board**, open a task and expand **Project plan and subtasks**.
2. Assign a project and milestone. Set an optional due date and cost estimate. The estimate is a forecast. The original budget controls approvals.
3. Add another task as a dependency and add checklist items. **Save plan** records these changes together.
4. Use the board to filter by project, dependencies, unfinished subtasks or upcoming deadlines. **Saved views** remembers the current search and filters for the workspace. Search includes projects, milestones and subtasks. A task's history search can filter to decisions.
5. The overview links to active tasks with unresolved dependencies or a date no later than seven days from today. Calendar days use the browser's local date. No notifications leave this device.

A dependency clears when the other task is shipped with verified evidence, reconciled costs, all its subtasks complete and its own dependencies satisfied. A later dispute or withdrawal can reopen the dependency. Paused, stopped and missing dependencies stay visible. Remove an obsolete link explicitly. A cycle is rejected. Dependencies and checklists affect board organization and remind you before recording shipment. Only the native acceptance checks determine verified status.

## Reuse a workflow

After saving a plan, reopen the task and choose **Save as a workflow**. Enter a unique name. From **New task**, select **Start from a workflow** and review its source before applying it.

The template refers to the original task's frozen skills, model labels, constraints and acceptance rules. It stores a copy of the saved project, milestone, estimated cost and unchecked subtasks. Edit the project and milestone to reuse a workflow across projects. If the original task is unavailable, the template cannot be applied. No work history, deadline, dependency, spending authority or tool permission transfers. Choose a goal, budget and permissions for each new task. Task creation and the optional plan are separate writes. If attaching the plan fails, inspect the newly created task and add its plan directly.

## Storage and limits

The private workspace stores plans, views and workflows in plain JSON under `.dashboard/planning.json`. Native task files and exported evidence stay separate. Back up dashboard settings with the matching task store. Avoid secrets in every field. An unreadable planning file produces a warning. Existing native tasks remain accessible and Center refuses to overwrite the damaged plans.

The server checks the displayed revision and replaces the file atomically while holding the workspace lock. A stale edit needs a refresh. The file is limited to 2 MiB, 10,000 plans, 100 views and 100 templates. Each plan supports up to 128 dependencies and 100 subtasks. The system stays within the existing dashboard's 256 KiB request limit.

Run `python3 -B dashboard/test_planning.py -v` after building both engines. All tests use temporary stores.
