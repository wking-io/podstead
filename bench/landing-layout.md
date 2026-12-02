# Landing artwork placement

The public landing page applies fixed desktop percentages from `defaultLayout` and retains an independent mobile profile or responsive flow at 760px and below. `sites/landing/test/layout.spec.ts` verifies drawing centers, widths, rotation, breakpoint changes, browser-draft isolation and mobile overflow. There are no public drag, resize, rotate or clipboard controls, and placement changes do not rebuild raster artwork.

The former arrangement editor remains a development source module. Its interaction workload is no longer part of the published landing page.
