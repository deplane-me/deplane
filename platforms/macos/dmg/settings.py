# dmgbuild's settings for Deplane Server's disk image (scripts/dmg.sh): the
# app on the left, Applications on the right, the background
# with its arrow between them (dmg/background.html). Passed in with -D: app
# (the notarised Deplane Server.app) and background (the 1x+2x TIFF).
import os

application = defines["app"]  # noqa: F821 (dmgbuild defines it)
appname = os.path.basename(application)

format = "UDZO"
filesystem = "HFS+"
files = [application]
symlinks = {"Applications": "/Applications"}
hide_extensions = [appname]

# The disk's own icon (on the desktop, in Finder's sidebar and title bar):
# the standard disk badged with the app's icon, as Chrome's and Arc's are.
app_icon = os.path.join(application, "Contents", "Resources", "AppIcon.icns")
if os.path.exists(app_icon):
    badge_icon = app_icon

background = defines["background"]  # noqa: F821
window_rect = ((200, 140), (640, 420))
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
icon_size = 128
text_size = 13
# Under the arrow in the background: keep these in step with it.
icon_locations = {appname: (170, 205), "Applications": (470, 205)}
