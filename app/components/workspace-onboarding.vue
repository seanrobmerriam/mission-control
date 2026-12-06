<template>
  <div class="absolute inset-0 grid place-items-center p-6">
    <div class="w-full max-w-md rounded-2xl border border-default bg-default/90 p-6 shadow-2xl backdrop-blur-xl">
      <div class="mb-5 flex items-center gap-3">
        <div class="grid size-10 place-items-center rounded-xl bg-primary/15">
          <UIcon
            name="i-lucide-target"
            class="size-6"
          />
        </div>
        <div>
          <h1 class="text-lg font-semibold text-highlighted">
            Welcome to Mission Control
          </h1>
          <p class="text-sm text-muted">
            A persistent desktop for directing agents and reviewing their work.
          </p>
        </div>
      </div>
      <WorkspaceCreateForm />
    </div>
  </div>
</template>
