## ADDED Requirements

### Requirement: Ordinary starts support a first profitable factory
The game SHALL offer regional starts with a nearby source, a first contract worth at least 500, and a basic factory that can earn a positive daily result with the initial two stations and one diesel train. The guide SHALL retain the selected recipe while purchasing stations.

#### Scenario: Regional card
- **WHEN** the player follows the first order, builds the recommended factory and sells one product locally per day
- **THEN** the first delivery day and the first sale day each have positive operating profit, with investment listed separately

#### Scenario: Custom start without a reachable source
- **WHEN** the guide cannot find a path for any basic factory
- **THEN** it explains the limitation and offers to end the lesson without resetting the game

### Requirement: Explain costs and interrupted freight
The UI SHALL separate trip profit from daily upkeep and point to an actionable station when industrial freight stops.

#### Scenario: No room for the next load
- **WHEN** the next daily shipment exceeds free capacity
- **THEN** the main action opens the relevant warehouse with the missing quantity instead of highlighting the next day

#### Scenario: Industrial station acquired by an opponent
- **WHEN** an opponent buys a station with a factory or an active freight stop
- **THEN** the player can locate the redemption offer from the main action and recover the existing yard

### Requirement: Optional local surplus sales
The game SHALL default to manual sales. For each owned yard and product the player MAY select a retention quantity or disable automatic sales.

#### Scenario: End of production
- **WHEN** all factories have finished processing for the day
- **THEN** only stored finished products above the selected reserve sell at the local price and enter that day's cash and ledger once

### Requirement: Fleet replacement
The vehicle shop SHALL expose fleet replacement and enforce funds, upgrade direction and the twelve-station EMU unlock in game logic.

#### Scenario: Upgrade while running
- **WHEN** the player purchases a higher model
- **THEN** the purchase is recorded once as investment and current trips finish using their original schedules
