-- usage: osascript keys.applescript <app> type <text>
--        osascript keys.applescript <app> home
-- Keys go to whichever app is in front, so that is checked right before typing.
-- The text arrives as an argument and is never built into the script.
on run args
	set appName to item 1 of args
	set command to item 2 of args
	tell application "System Events"
		set frontName to name of first application process whose frontmost is true
		if frontName is not appName then error "another app is in front: " & frontName
		if command is "type" then
			keystroke (item 3 of args)
		else if command is "home" then
			keystroke "1" using {command down}
		else
			error "unknown command: " & command
		end if
	end tell
end run
