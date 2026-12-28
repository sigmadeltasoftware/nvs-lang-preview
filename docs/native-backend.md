# Explaining optimizations

Run the following command at the root of the local preview with your selected nvs executable.

```sh
nvs explain --optimizations docs/verify-optimizations.nvs --verify
```

[The example](verify-optimizations.nvs) contains a list sum, a byte calculation and an indexed read.

- In the sum, a range ending at the list length excludes that length. The element read can drop its bounds check. The sum of valid elements may still overflow, so addition stays checked.
- The low four bits are at most 15. Multiplying by 17 yields at most 255, which fits a byte. Adding one may still fail.
- An arbitrary index has no established relationship to the length. The read keeps its check.

Read the applied, retained and unverified counts separately. A verified row refers to its reported transformation in the intermediate representation. Later compiler stages and the complete behavior of the application need other evidence.
