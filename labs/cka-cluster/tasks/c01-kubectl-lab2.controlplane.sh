# items/c01-kubectl.yaml lab2
rm -f /opt/answers/kctl-nightly.yaml
k delete cronjob kctl-nightly --ignore-not-found
