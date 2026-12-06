export default defineAppConfig({
  ui: {
    colors: {
      primary: 'convex',
      secondary: 'ember',
      accent: 'plum',
      error: 'ember',
      neutral: 'sand'
    },
    // Dark brown text reads better than white on the Convex yellow.
    button: {
      compoundVariants: [{ color: 'primary', variant: 'solid', class: 'text-(--color-sand-900)' }]
    }
  }
})
