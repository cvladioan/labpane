# items/c03-extensions.yaml lab13
k delete validatingadmissionpolicybinding c03-lab13-replica-cap-binding --ignore-not-found
k delete validatingadmissionpolicy c03-lab13-replica-cap --ignore-not-found
fresh_ns c03-lab13
k label ns c03-lab13 c03lab13=guarded --overwrite
