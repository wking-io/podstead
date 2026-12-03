# Landing artwork placement

The public landing page places the drawings with the desktop and mobile percentages from `defaultLayout` inside a centered design frame that scales uniformly to fit short or narrow windows. `sites/landing/test/layout.spec.ts` verifies drawing centers, widths, rotation, constant offsets from the viewport center as the window grows, short-window scaling, browser-draft isolation and overflow. There are no public drag, resize, rotate or clipboard controls, and placement changes do not rebuild raster artwork.

The former arrangement editor remains a development source module. Its interaction workload is no longer part of the published landing page.
