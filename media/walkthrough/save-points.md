# Keep save points

A save point keeps the whole project as it is now, under a name you choose, such
as "Before the rewrite". Later you can:

- see what changed since any save point;
- compare a scribble with an earlier version, and restore that version;
- put the whole project back the way it was.

Nothing is ever lost: going back adds a new save point, so the newer versions
stay in the history too.

Save points use git, but you need no git knowledge. After the first one,
Scribbler also keeps your saved changes on a timer, every 10 minutes. The first
time, Scribbler asks for the name and email git puts on every save point.

To write on two computers, connect the project to a server. **Scribbler: Connect
to GitHub…** signs in with your GitHub account in VS Code and creates a private
repository for it; **Scribbler: Connect to a Server…** takes the address of an
empty repository on GitLab or anywhere else. On the other computer, **Scribbler:
Open Project from Server…** copies it there.
