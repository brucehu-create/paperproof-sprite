"""Plan the synthetic illustration on the Sprite, without accepting user files.

Try a grid first. If its type would be too large for the original slots, try
stacking the panels. Retain a 20:9 bitmap and render it from the original field.
The browser measures the exported SVG independently after applying the plan.
"""
from math import ceil


def make_plan(profile):
    width = profile['width']
    size = profile['pt']
    density = profile['dpi']
    attempts = []
    for arrangement, units in [('grid', 1000), ('stack', 500)]:
        floor = max(15, ceil(size * 25.4 * units / (72 * width)))
        pixels = max(1600, 20 * ceil(400 * width * density / (units * 25.4 * 20)))
        fits = floor <= 21 and pixels <= 3200
        attempts.append({'layout':arrangement, 'font':floor, 'pixels':pixels, 'fits':fits})
        if fits:
            return {
                'layout':arrangement, 'font':floor, 'pixels':pixels,
                'expectedPt':floor * 72 * width / (units * 25.4),
                'expectedPpi':pixels * 25.4 * units / (400 * width),
                'tried':attempts,
            }
    # A layout beyond these budgets needs new artwork or a human decision.
    return {'layout':'manual', 'tried':attempts}


def plan_profiles(rules):
    return {profile['id']:make_plan(profile) for profile in rules['profiles']}
