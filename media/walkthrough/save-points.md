# Keep save points

A save point keeps the whole project as it is now, under a name you choose, such
as "Before the rewrite". Later you can:

- see what changed since any save point;
- compare a scribble with an earlier version, and restore that version;
- put the whole project back the way it was.

Nothing is ever lost: going back adds a new save point, so the newer versions
stay in the history too.

Save points use git, but you need no git knowledge. After the first one,
Scribbles also keeps your saved changes on a timer, every 10 minutes. The first
time, Scribbles asks for the name and email git puts on every save point.
