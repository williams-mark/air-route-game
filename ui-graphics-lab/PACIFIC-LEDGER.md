# Pacific Ledger

Use the cool sea-glass chart from Pacific Atlas with the warm paper, serif headings, and ruled figures of Jet Age Ledger. Terracotta connects the selected route on the chart to its airport codes in the inspector and its row in the route list.

## Color roles

| Role | Color | Apply to |
| --- | --- | --- |
| Surface | `#F4EADA` | Planner header and route list |
| Panel | `#FFF6E7` | Route inspector and route controls |
| Water | `#D9E5DD` | Main chart field |
| Land | `#EFE1C4` | Coastline interiors |
| Grid | `#A6BCAF` | Chart grid and coastlines |
| Rule | `#8B8B72` | Dividers, control borders, and inspector rows |
| Ink | `#303932` | Primary text and figures |
| Muted ink | `#47554B` | Labels, secondary text, and unselected routes |
| Terracotta | `#88412F` | Route selection and active controls |
| On terracotta | `#FFFFFF` | Text on filled active controls |
| On target | `#2A674C` | Healthy load status |
| Watch | `#79490D` | Borderline load status |
| At risk | `#942E46` | Low load status |

## Typography and layout

- Use Georgia for the region title and the selected airport pair. Use Segoe UI or the system sans serif for control labels, city names, and decision copy.
- Set airport codes, section labels, and right-aligned route figures in Cascadia Mono or Consolas so numbers line up as the player compares routes.
- Keep the chart prominent. Place a cream inspector to its right on wide screens and directly below it on narrow screens. Put the route selector below both.
- Order the inspector from airport pair and city names to status, aircraft, frequency, forecast load, and weekly profit. Finish with a short decision cue.
- Use a fine double rule at the chart header and between chart and desktop inspector. Use single rules between metrics and nearly square corners on controls.

## Route states

- **Network view.** Draw scheduled routes with solid lines and proposed routes with dashes. Use a thicker terracotta stroke and filled airport marks for the selected route.
- **Load factor view.** Use solid green for **On target**, dashed ochre for **Watch**, and dotted berry for **At risk**. Keep the selected stroke thicker here as well.
- Label the states in the legend and inspector, and show the load percentage in the route list and inspector. The lab's sample thresholds start at 80% for **On target** and 70% for **Watch**.

[Interactive prototype](index.html#pacific-ledger) · [CSS palette tokens](palettes.css)
